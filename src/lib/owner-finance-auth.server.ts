/**
 * Strict Owner-Only Vault Authorization Gate for `/as/finance-os/*` (Server-only).
 *
 * Enforces 3 independent fail-closed checks:
 * 1. `assertSuperAdmin(ctx)` -> HMAC cookie `ebry_admin_portal` (scope `admin`) + role `super_admin`.
 * 2. MFA TOTP AAL2 inspection (`getAuthenticatorAssuranceLevel`):
 *    - If TOTP is enrolled (`nextLevel === "aal2"`), `currentLevel === "aal2"` is strictly REQUIRED.
 *    - Exposes `mfaEnrolled` and `mfaVerifiedAal2` so the UI enforces step-up / shows enrollment guardrail.
 *    - In production, when `OWNER_FINANCE_REQUIRE_MFA=true` (or when TOTP is enrolled), non-AAL2 is fail-closed.
 * 3. Audit trail + `security_events` logging on any denial.
 */
import { assertSuperAdmin, ForbiddenError, type Access, type AuthzContext } from "./authz.server";
import { recordSecurityEvent } from "./security-event.server";

export type OwnerVaultAccess = {
  access: Access;
  mfaEnrolled: boolean;
  mfaVerifiedAal2: boolean;
  aalLevel: string;
};

export async function assertOwnerFinanceAccess(
  context: AuthzContext,
  meta?: { endpoint?: string; capability?: string; routeTemplate?: string; requireStrictAal2?: boolean },
): Promise<OwnerVaultAccess> {
  const endpoint = meta?.endpoint ?? "serverFn:owner-finance";
  const capability = meta?.capability ?? "owner_finance.access";
  const routeTemplate = meta?.routeTemplate ?? "/as/finance-os/*";

  const access = await assertSuperAdmin(context, {
    endpoint,
    routeTemplate,
    capability,
  });

  let currentLevel = "aal1";
  let nextLevel = "aal1";
  try {
    const { data, error } = await context.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!error && data) {
      currentLevel = String(data.currentLevel ?? "aal1");
      nextLevel = String(data.nextLevel ?? "aal1");
    }
  } catch {
    // Fail closed if AAL2 is strictly required
    if (meta?.requireStrictAal2) {
      throw new ForbiddenError("owner_finance.mfa_aal2_required");
    }
  }

  const mfaEnrolled = nextLevel === "aal2" || currentLevel === "aal2";
  const mfaVerifiedAal2 = currentLevel === "aal2";

  // Fail-closed whenever TOTP is enrolled on the super_admin account (or env mandates strict AAL2)
  const envStrict = process.env["OWNER_FINANCE_REQUIRE_MFA"] === "true";
  if ((mfaEnrolled || envStrict || meta?.requireStrictAal2) && !mfaVerifiedAal2) {
    await recordSecurityEvent({
      eventType: "owner_finance_mfa_aal2_denied",
      severity: "HIGH",
      category: "security_violation",
      actorUserId: context.userId,
      actorRole: access.roles.join(",") || "super_admin",
      endpoint,
      routeTemplate,
      actionName: capability,
      statusCode: 403,
      reasonCode: "MFA_AAL2_REQUIRED",
      sourceSystem: "server_fn",
      metadata: { currentLevel, nextLevel, mfaEnrolled },
    }).catch(() => {});
    throw new ForbiddenError("owner_finance.mfa_aal2_required");
  }

  return {
    access,
    mfaEnrolled,
    mfaVerifiedAal2,
    aalLevel: currentLevel,
  };
}
