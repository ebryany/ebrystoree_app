import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AI_SHIFT_SLOT_META,
  AI_STAFF_TOOL_CATALOG,
  evaluateFlowCondition,
  getJakartaClockParts,
  isTimeWithinShiftWindow,
  readSafeNestedValue,
  resolveSafeFlowTemplate,
  validateEbryFlowDag,
  type EbryFlowEdgeDTO,
  type EbryFlowNodeDTO,
} from "@/lib/staff/staff.shared";
import { computeCanonicalArgsSha256 } from "@/lib/staff/ai-workforce.server";

describe("EbryOS AI Workforce 24/7, 9Router & Real n8n EbryFlow Engine (OWASP Agentic ASI01-ASI10)", () => {
  it("menentukan Shift Pagi, Siang, dan Malam WIB secara akurat termasuk lintasan tengah malam", () => {
    // 08:30 WIB = 01:30 UTC -> pagi
    expect(getJakartaClockParts(new Date("2026-12-21T01:30:00Z")).shiftSlot).toBe("pagi");
    // 17:45 WIB = 10:45 UTC -> siang
    expect(getJakartaClockParts(new Date("2026-12-21T10:45:00Z")).shiftSlot).toBe("siang");
    // 23:30 WIB = 16:30 UTC -> malam
    expect(getJakartaClockParts(new Date("2026-12-21T16:30:00Z")).shiftSlot).toBe("malam");
    // 03:15 WIB = 20:15 UTC hari sebelumnya -> malam
    expect(getJakartaClockParts(new Date("2026-12-20T20:15:00Z")).shiftSlot).toBe("malam");

    // Midnight wrap window 23:00 -> 07:00
    expect(isTimeWithinShiftWindow("23:30", "23:00", "07:00")).toBe(true);
    expect(isTimeWithinShiftWindow("02:15", "23:00", "07:00")).toBe(true);
    expect(isTimeWithinShiftWindow("06:59", "23:00", "07:00")).toBe(true);
    expect(isTimeWithinShiftWindow("07:00", "23:00", "07:00")).toBe(false);
    expect(isTimeWithinShiftWindow("14:00", "23:00", "07:00")).toBe(false);
    expect(Object.keys(AI_SHIFT_SLOT_META)).toEqual(["pagi", "siang", "malam"]);
  });

  it("ekspresi n8n aman tanpa eval() dan tahan terhadap prototype pollution (__proto__/constructor)", () => {
    const ctx = {
      input: { message: "Cek NATA-261221-ABCD" },
      prev: { reply: "Pesanan lunas", issueCount: 3 },
      nodes: { ai_nadia: { reply: "Sudah dikirim ke pelanggan" } },
    };

    expect(
      resolveSafeFlowTemplate("In: {{input.message}} | Out: {{nodes.ai_nadia.reply}}", ctx),
    ).toBe("In: Cek NATA-261221-ABCD | Out: Sudah dikirim ke pelanggan");

    // Prototype pollution attempts MUST resolve to undefined / empty
    expect(readSafeNestedValue(ctx, "__proto__.polluted")).toBeUndefined();
    expect(readSafeNestedValue(ctx, "input.constructor.prototype")).toBeUndefined();
    expect(resolveSafeFlowTemplate("{{__proto__.toString}}", ctx)).toBe("");
  });

  it("evaluator IF/ELSE nyata mendukung percabangan contains, gt, equals, dan truthy", () => {
    const ctx = {
      prev: { reply: "Mohon ditinjau Owner. ESCALATE", issueCount: 4, orderFound: true },
    };
    expect(
      evaluateFlowCondition({
        field: "prev.reply",
        operator: "contains",
        expectedValue: "escalate",
        ctx,
      }).matched,
    ).toBe(true);
    expect(
      evaluateFlowCondition({
        field: "prev.reply",
        operator: "contains",
        expectedValue: "SELESAI_TANPA_ESKALASI",
        ctx,
      }).matched,
    ).toBe(false);
    expect(
      evaluateFlowCondition({
        field: "prev.issueCount",
        operator: "gt",
        expectedValue: "0",
        ctx,
      }).matched,
    ).toBe(true);
    expect(
      evaluateFlowCondition({
        field: "prev.issueCount",
        operator: "gt",
        expectedValue: "10",
        ctx,
      }).matched,
    ).toBe(false);
    expect(
      evaluateFlowCondition({
        field: "prev.orderFound",
        operator: "truthy",
        ctx,
      }).matched,
    ).toBe(true);
  });

  it("DAG validator menerima node ai_agent & tool_query serta menolak cycle dan node liar (OWASP ASI05)", () => {
    const validNodes: EbryFlowNodeDTO[] = [
      { id: "t1", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "Trigger" } },
      { id: "q1", position: { x: 200, y: 0 }, data: { kind: "tool_query", label: "DB Query" } },
      { id: "a1", position: { x: 400, y: 0 }, data: { kind: "ai_agent", label: "Nadia 9Router" } },
      { id: "c1", position: { x: 600, y: 0 }, data: { kind: "condition", label: "IF" } },
    ];
    const validEdges: EbryFlowEdgeDTO[] = [
      { id: "e1", source: "t1", target: "q1" },
      { id: "e2", source: "q1", target: "a1" },
      { id: "e3", source: "a1", target: "c1" },
    ];
    expect(validateEbryFlowDag(validNodes, validEdges).ok).toBe(true);

    // Tolak jenis node liar seperti bash / http_raw
    const evilNodes: any[] = [
      { id: "t1", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "T" } },
      { id: "x1", position: { x: 100, y: 0 }, data: { kind: "bash_exec", label: "Evil" } },
    ];
    expect(validateEbryFlowDag(evilNodes, []).ok).toBe(false);

    // Pastikan katalog tool AI tidak memiliki bash/shell/raw_sql
    const toolIds = AI_STAFF_TOOL_CATALOG.map((t) => t.id);
    expect(toolIds.some((id) => /bash|shell|exec|raw_sql/i.test(id))).toBe(false);
  });

  it("pengikatan SHA-256 HITL bersifat deterministik terhadap urutan key JSON (OWASP ASI02/ASI09)", () => {
    const h1 = computeCanonicalArgsSha256({ b: 2, a: "refund", nested: { y: true, x: 1 } });
    const h2 = computeCanonicalArgsSha256({ a: "refund", nested: { x: 1, y: true }, b: 2 });
    const hTampered = computeCanonicalArgsSha256({ a: "refund_999m", nested: { x: 1, y: true }, b: 2 });
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hTampered);
  });

  it("migrasi SQL 20261221220000 menegakkan FORCE RLS, REVOKE, 3 RPC atomik, & seed 4 AI Staff + 3 Flow n8n", () => {
    const sql = readFileSync(
      "supabase/migrations/20261221220000_ebryos_ai_workforce_9router_engine.sql",
      "utf8",
    );

    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON TABLE");
    expect(sql).toContain("SET search_path = ''");
    expect(sql).toContain("arguments_sha256");

    for (const fn of [
      "ai_staff_consume_budget_atomic",
      "ai_staff_rotate_shift_session",
      "ai_staff_decide_approval_atomic",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`);
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
    }

    for (const handle of ["nadia-cs", "raka-ops", "seno-sec", "bima-shiftlead"]) {
      expect(sql).toContain(`'${handle}'`);
    }
    expect(sql).toContain("n8n-ai-cs-24x7-ebrystore");
    expect(sql).toContain("n8n-ai-ops-digiflazz-watchdog");
    expect(sql).toContain("n8n-ai-shift-handover-briefing");
  });

  it("kontrak runtime 9Router, engine EbryFlow, cron tick, & Live Chat hook terhubung nyata tanpa eval", () => {
    const workerSrc = readFileSync("src/lib/staff/ai-workforce.server.ts", "utf8");
    expect(workerSrc).toContain("wrapUntrustedData");
    expect(workerSrc).toContain("evaluateGuardrailInput");
    expect(workerSrc).toContain("evaluateGuardrailOutput");
    expect(workerSrc).toContain("ai_staff_consume_budget_atomic");
    expect(workerSrc).toContain("NINE_ROUTER_INTERNAL_URL");
    expect(workerSrc).toContain("127\\.0\\.0\\.1:20128");
    expect(workerSrc).toContain("stream: false");
    expect(workerSrc).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(/);

    const flowEngSrc = readFileSync("src/lib/staff/ebryflow-engine.server.ts", "utf8");
    expect(flowEngSrc).toContain("runAiStaffAgentTask");
    expect(flowEngSrc).toContain("evaluateFlowCondition");
    expect(flowEngSrc).toContain("sourceHandle");
    expect(flowEngSrc).toContain("input_json");
    expect(flowEngSrc).toContain("output_json");

    const liveChatSrc = readFileSync("src/lib/public-live-chat.functions.ts", "utf8");
    expect(liveChatSrc).toContain("handleInboundLiveChatWithAiStaff");

    const cronSrc = readFileSync("src/routes/api/public/jobs/ai-staff-tick.ts", "utf8");
    expect(cronSrc).toContain("authorizeInternalCronRequest");
    expect(cronSrc).toContain("runAiShiftRotationTick");
  });

  it("subdomain staff.ebrystore.com mengizinkan clean URL /ai tanpa redirect lintas host", async () => {
    const { computePortalHostRedirect, isStaffCleanPath } = await import("@/lib/portal-domains");
    expect(isStaffCleanPath("/ai")).toBe(true);
    expect(computePortalHostRedirect("staff.ebrystore.com", "/ai")).toBeNull();
    expect(computePortalHostRedirect("staff.ebrystore.com", "/staff/ai")).toBeNull();
    // Pastikan /as/ai tetap terisolasi ke aisystem.ebrystore.com
    expect(computePortalHostRedirect("staff.ebrystore.com", "/as/ai")).toBe(
      "https://aisystem.ebrystore.com/as/ai",
    );
  });
});
