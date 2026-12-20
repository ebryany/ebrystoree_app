/**
 * Server-only: Otorisasi & auto-bootstrap profil untuk EbryOS Staff ERP (`staff.ebrystore.com`).
 *
 * Keamanan Fail-Closed:
 * - Wajib memiliki sesi Supabase sah + cookie HttpOnly `ebry_admin_portal` dengan `staffVerified === true`
 *   (scope `staff` atau `admin`).
 * - Akun dengan `staff_profiles.status` = `offboarded` atau `suspended` langsung ditolak.
 * - Setiap pelanggaran izin dicatat ke `audit_logs` & `security_events`.
 */
import { readAdminPortalState } from "@/lib/admin-portal.server";
import { ForbiddenError, loadAccess, writeAudit, type Access, type AuthzContext } from "@/lib/authz.server";
import { recordSecurityEvent } from "@/lib/security-event.server";
import type { StaffDepartment } from "./staff.shared";

export const STAFF_ROLES = new Set(["operator", "support", "finance", "admin", "super_admin"]);

export type StaffProfileLite = {
  user_id: string;
  employee_code: string;
  full_name: string;
  department: StaffDepartment;
  job_title: string;
  employment_type: string;
  status: string;
  manager_user_id: string | null;
  ptkp_status: string;
  base_salary_idr: number;
  fixed_allowance_idr: number;
  commission_rate_bps: number;
  bpjs_kes_active: boolean;
  bpjs_tk_active: boolean;
  availability_status: string;
  availability_note: string | null;
  bank_name: string | null;
  bank_account_masked: string | null;
  bank_holder_name: string | null;
  joined_at: string;
};

export type StaffAccessContext = {
  access: Access;
  profile: StaffProfileLite;
  portalScope: string;
};

function inferDepartmentFromRoles(roles: string[]): StaffDepartment {
  if (roles.includes("super_admin")) return "executive";
  if (roles.includes("finance")) return "finance";
  if (roles.includes("support")) return "customer_support";
  if (roles.includes("admin")) return "marketplace_ops";
  return "operations";
}

function inferTitleFromRoles(roles: string[]): string {
  if (roles.includes("super_admin")) return "Founder & Executive";
  if (roles.includes("admin")) return "Operations Manager";
  if (roles.includes("finance")) return "Finance Operations";
  if (roles.includes("support")) return "Customer Support Specialist";
  return "Service Operator";
}

export function isStaffRoleEligible(access: Access): boolean {
  return (
    access.isSuperAdmin ||
    access.roles.some((r) => STAFF_ROLES.has(r)) ||
    access.permissions.includes("staff.portal.view")
  );
}

/**
 * Pastikan user staf aktif sudah memiliki baris `staff_profiles` (auto-bootstrap aman
 * agar Founder/Admin/Operator/Support/Finance eksisting langsung bisa bekerja di staff.ebrystore.com).
 */
export async function ensureStaffProfileRow(
  userId: string,
  roles: string[],
): Promise<StaffProfileLite | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const { data: existing } = await sb
    .from("staff_profiles")
    .select(
      "user_id, employee_code, full_name, department, job_title, employment_type, status, manager_user_id, ptkp_status, base_salary_idr, fixed_allowance_idr, commission_rate_bps, bpjs_kes_active, bpjs_tk_active, availability_status, availability_note, bank_name, bank_account_masked, bank_holder_name, joined_at",
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (existing) return existing as StaffProfileLite;

  // Ambil nama dari public.profiles
  const { data: pubProfile } = await sb
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();

  const fullName =
    typeof pubProfile?.full_name === "string" && pubProfile.full_name.trim().length >= 2
      ? pubProfile.full_name.trim().slice(0, 120)
      : "Tim Ebrystore";
  const shortCode = userId.replace(/-/g, "").slice(0, 6).toUpperCase();
  const employeeCode = `EMP-${shortCode}`;

  const { data: inserted } = await sb
    .from("staff_profiles")
    .upsert(
      {
        user_id: userId,
        employee_code: employeeCode,
        full_name: fullName,
        department: inferDepartmentFromRoles(roles),
        job_title: inferTitleFromRoles(roles),
        employment_type: roles.includes("operator") ? "freelance" : "full_time",
        status: "active",
        availability_status: "online",
      },
      { onConflict: "user_id" },
    )
    .select(
      "user_id, employee_code, full_name, department, job_title, employment_type, status, manager_user_id, ptkp_status, base_salary_idr, fixed_allowance_idr, commission_rate_bps, bpjs_kes_active, bpjs_tk_active, availability_status, availability_note, bank_name, bank_account_masked, bank_holder_name, joined_at",
    )
    .maybeSingle();

  return (inserted as StaffProfileLite) ?? null;
}

export async function assertStaffAccess(
  context: AuthzContext,
  requiredPermission?: string,
  meta?: { endpoint?: string },
): Promise<StaffAccessContext> {
  const access = await loadAccess(context);
  const portalState = readAdminPortalState(context.userId);
  const endpoint = meta?.endpoint ?? `staff:${requiredPermission ?? "portal"}`;

  if (!portalState.staffVerified) {
    await recordSecurityEvent({
      eventType: "staff_portal_gate_denied",
      severity: "MEDIUM",
      category: "security_violation",
      actorUserId: context.userId,
      actorRole: access.roles.join(",") || "authenticated",
      endpoint,
      actionName: requiredPermission ?? "staff.portal.view",
      statusCode: 403,
      reasonCode: "STAFF_PORTAL_GATE_REQUIRED",
      sourceSystem: "server_fn",
      metadata: { portal: portalState.portal ?? "none" },
    });
    throw new ForbiddenError("staff.portal.gate");
  }

  if (!isStaffRoleEligible(access)) {
    await writeAudit(context, {
      action: "staff.access_denied",
      entityType: "staff_portal",
      after: { endpoint, roles: access.roles },
    });
    throw new ForbiddenError("staff.portal.view");
  }

  if (
    requiredPermission &&
    !access.isSuperAdmin &&
    !access.permissions.includes(requiredPermission)
  ) {
    await writeAudit(context, {
      action: "staff.permission_denied",
      entityType: "permission",
      after: { requiredPermission, endpoint },
    });
    throw new ForbiddenError(requiredPermission);
  }

  const profile = await ensureStaffProfileRow(context.userId, access.roles);
  if (!profile) {
    throw new ForbiddenError("staff.profile.missing");
  }
  if (profile.status === "offboarded" || profile.status === "suspended") {
    throw new ForbiddenError("staff.account.inactive");
  }

  return {
    access,
    profile,
    portalScope: portalState.portal ?? "staff",
  };
}
