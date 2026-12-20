import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createAdminPortalCookieValue,
  verifyAdminPortalCookieValue,
} from "@/lib/admin-portal.server";
import {
  PORTAL_HOSTS,
  computePortalHostRedirect,
  isIsolatedPortalHost,
  isTrustedPortalHandoffUrl,
  portalKindFromHost,
  safeTargetPathForPortal,
} from "@/lib/portal-domains";
import { isScopeAllowedForTargetPortal } from "@/lib/portal-handoff.server";
import {
  calculateIndonesianMonthlyPayroll,
  calculateOvertimeIdr,
  lookupTerRateBps,
  maskBankAccountNumber,
  maskContactPii,
  resolveTerCategory,
  sanitizeCsvCell,
  validateEbryFlowDag,
  type EbryFlowNodeDTO,
} from "@/lib/staff/staff.shared";

function readRel(rel: string) {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

describe("EbryOS Staff ERP (staff.ebrystore.com) — Isolasi Portal, Payroll TER, EbryFlow DAG & OWASP", () => {
  it("mengisolasi subdomain staff.ebrystore.com dan mencegah eskalasi scope staff ke portal admin/security/finance", () => {
    expect(PORTAL_HOSTS.staff).toBe("staff.ebrystore.com");
    expect(portalKindFromHost("staff.ebrystore.com")).toBe("staff");
    expect(isIsolatedPortalHost("staff.ebrystore.com")).toBe(true);
    expect(computePortalHostRedirect("ebrystore.com", "/staff")).toBe(
      "https://staff.ebrystore.com/staff",
    );
    expect(computePortalHostRedirect("staff.ebrystore.com", "/")).toBeNull();
    expect(computePortalHostRedirect("staff.ebrystore.com", "/flow")).toBeNull();
    expect(computePortalHostRedirect("staff.ebrystore.com", "/chat")).toBeNull();
    expect(computePortalHostRedirect("staff.ebrystore.com", "/masuk")).toBeNull();
    expect(computePortalHostRedirect("staff.ebrystore.com", "/admin")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin",
    );
    expect(safeTargetPathForPortal("staff", "/staff/payroll")).toBe("/staff/payroll");
    expect(safeTargetPathForPortal("staff", "/admin/orders")).toBe("/staff");
    expect(
      isTrustedPortalHandoffUrl("https://staff.ebrystore.com/as/portal-handoff?code=abc"),
    ).toBe(true);

    // Zero Privilege Escalation untuk cookie scope "staff"
    const { value } = createAdminPortalCookieValue("user-staff-1", "staff", "Mozilla/5.0");
    const verified = verifyAdminPortalCookieValue(value, "user-staff-1", "Mozilla/5.0");
    expect(verified.staffVerified).toBe(true);
    expect(verified.adminVerified).toBe(false);
    expect(verified.seeVerified).toBe(false);

    expect(isScopeAllowedForTargetPortal("staff", "staff")).toBe(true);
    expect(isScopeAllowedForTargetPortal("staff", "admin")).toBe(false);
    expect(isScopeAllowedForTargetPortal("staff", "security")).toBe(false);
    expect(isScopeAllowedForTargetPortal("staff", "finance")).toBe(false);
    expect(isScopeAllowedForTargetPortal("admin", "staff")).toBe(true);
  });

  it("menghitung PPh 21 TER (PP 58/2023 Kat. A/B/C), BPJS Kesehatan/TK, dan Lembur UU Cipta Kerja secara akurat", () => {
    expect(resolveTerCategory("TK/0")).toBe("A");
    expect(resolveTerCategory("K/1")).toBe("B");
    expect(resolveTerCategory("K/3")).toBe("C");

    // Gaji di bawah PTKP (Rp4.500.000 TK/0) -> PPh 21 TER = 0%
    const low = calculateIndonesianMonthlyPayroll({
      ptkpStatus: "TK/0",
      baseSalaryIdr: 4_000_000,
      fixedAllowanceIdr: 500_000,
      overtimeHours: 0,
      commissionIdr: 0,
      reimbursementIdr: 150_000,
      ewaDeductionIdr: 0,
      bpjsKesActive: true,
      bpjsTkActive: true,
    });
    expect(low.terCategory).toBe("A");
    expect(low.terRateBps).toBe(0);
    expect(low.pph21Idr).toBe(0);
    expect(low.bpjsKesEmployeeIdr).toBe(45_000);
    expect(low.netPayIdr).toBeGreaterThan(4_000_000);

    // Simulasi gaji Rp11.500.000 + BPJS perusahaan (penambah bruto TER) -> bracket 4% (400 bps)
    const mid = calculateIndonesianMonthlyPayroll({
      ptkpStatus: "TK/0",
      baseSalaryIdr: 10_000_000,
      fixedAllowanceIdr: 1_500_000,
      overtimeHours: 2,
      commissionIdr: 0,
      reimbursementIdr: 0,
      ewaDeductionIdr: 500_000,
      bpjsKesActive: true,
      bpjsTkActive: true,
    });
    expect(mid.terRateBps).toBe(400);
    expect(mid.pph21Idr).toBeGreaterThan(450_000);
    expect(mid.ewaDeductionIdr).toBe(500_000);
    expect(mid.overtimeIdr).toBe(calculateOvertimeIdr(11_500_000, 2));
    expect(lookupTerRateBps("B", 12_000_000)).toBe(300);
  });

  it("memvalidasi DAG EbryFlow: menerima DAG bersih, menolak cycle, self-loop, dan node RCE/HTTP bebas", () => {
    const validNodes: EbryFlowNodeDTO[] = [
      { id: "n1", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "Chat Masuk" } },
      { id: "n2", position: { x: 200, y: 0 }, data: { kind: "skill", label: "AI Triage" } },
      { id: "n3", position: { x: 400, y: 0 }, data: { kind: "action", label: "Kirim Alert" } },
    ];
    const okRes = validateEbryFlowDag(validNodes, [
      { id: "e1", source: "n1", target: "n2" },
      { id: "e2", source: "n2", target: "n3" },
    ]);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.topologicalOrder).toEqual(["n1", "n2", "n3"]);
    }

    // Tolak cycle (n3 -> n1)
    const cycleRes = validateEbryFlowDag(validNodes, [
      { id: "e1", source: "n1", target: "n2" },
      { id: "e2", source: "n2", target: "n3" },
      { id: "e3", source: "n3", target: "n1" },
    ]);
    expect(cycleRes.ok).toBe(false);

    // Tolak self-loop
    const selfLoop = validateEbryFlowDag(validNodes, [{ id: "e1", source: "n2", target: "n2" }]);
    expect(selfLoop.ok).toBe(false);

    // Tolak node berbahaya (RCE / SSRF)
    const unsafeRes = validateEbryFlowDag(
      [
        validNodes[0],
        {
          id: "bad",
          position: { x: 200, y: 0 },
          data: { kind: "http_request" as never, label: "Arbitrary HTTP" },
        },
      ],
      [{ id: "e1", source: "n1", target: "bad" }],
    );
    expect(unsafeRes.ok).toBe(false);
  });

  it("melindungi PII melalui masking dan sanitasi formula CSV", () => {
    expect(maskBankAccountNumber("1234567890")).toBe("******7890");
    expect(maskContactPii("081234567890")).toBe("0812****890");
    expect(maskContactPii("karyawan@ebrystore.com")).toBe("ka***@ebrystore.com");
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe(`"'=CMD|' /C calc'!A0"`);
  });

  it("menegakkan FORCE RLS, anti-self-approval, 1-click offboarding, dan nol AI slop pada SQL & UI EbryOS Staff", () => {
    const sql = readRel("supabase/migrations/20261221030000_ebryos_staff_erp_suite.sql");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("staff_offboard_atomic");
    expect(sql).toContain("staff_post_payroll_to_opex");
    expect(sql).toContain("v_row.user_id = _reviewer_id");
    expect(sql).toContain("realtime.messages");

    const uiFiles = [
      "src/components/staff/staff-shell.tsx",
      "src/components/staff/staff-overview-view.tsx",
      "src/components/staff/staff-flow-canvas.tsx",
      "src/components/staff/staff-chat-cs-view.tsx",
      "src/components/staff/staff-attendance-view.tsx",
      "src/components/staff/staff-directory-view.tsx",
      "src/components/staff/staff-payroll-view.tsx",
      "src/components/staff/staff-contracts-view.tsx",
      "src/components/staff/staff-tasks-ops-view.tsx",
      "src/components/staff/staff-composio-sop-view.tsx",
      "src/routes/staff.tsx",
      "src/routes/staff.masuk.tsx",
    ];
    for (const rel of uiFiles) {
      const src = readRel(rel);
      expect(src, `${rel} tidak boleh mengandung em-dash`).not.toContain("\u2014");
      expect(src, `${rel} tidak boleh mengimpor Sparkles/Zap`).not.toMatch(/\b(Sparkles|Zap)\b/);
    }
    expect(readRel("src/components/staff/staff-directory-view.tsx")).toContain(
      "<AlertDialogCancel autoFocus>",
    );
  });
});
