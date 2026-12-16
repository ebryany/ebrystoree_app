import { describe, expect, it } from "vitest";

import {
  computePortalHostRedirect,
  isIsolatedPortalHost,
  safeTargetPathForPortal,
} from "../portal-domains";
import {
  decryptHandoffSession,
  encryptHandoffSession,
  isScopeAllowedForTargetPortal,
} from "../portal-handoff.server";

describe("Isolasi 3 Subdomain Portal Internal (dash-sysadmin, studio-sys, syssecurity-system)", () => {
  it("mengarahkan jalur dashboard dari app.ebrystore.my.id ke subdomain masing-masing", () => {
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/admin")).toBe(
      "https://dash-sysadmin.ebrystore.my.id/admin",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/admin/orders", "?tab=paid")).toBe(
      "https://dash-sysadmin.ebrystore.my.id/admin/orders?tab=paid",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/see/as/socialadmin")).toBe(
      "https://dash-sysadmin.ebrystore.my.id/see/as/socialadmin",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/see/studio")).toBe(
      "https://studio-sys.ebrystore.my.id/see/studio",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/see/studio/ide")).toBe(
      "https://studio-sys.ebrystore.my.id/see/studio/ide",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/see/securityserv/rules")).toBe(
      "https://syssecurity-system.ebrystore.my.id/as/see/securityserv/rules",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/finance-os")).toBe(
      "https://as-finance-system.ebrystore.my.id/as/finance-os",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/trences/sniper")).toBe(
      "https://trences-system.ebrystore.my.id/as/trences/sniper",
    );
  });

  it("membiarkan halaman login, API, serverFn, dan toko publik di app.ebrystore.my.id berjalan normal", () => {
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/katalog")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/dashboard")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/as/feb/auth/admin")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/see/masuk")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/api/public/payments/webhook")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/_serverFn/test")).toBeNull();
  });

  it("mengarahkan root `/` pada setiap subdomain internal ke beranda portalnya dan memisahkan rute silang", () => {
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/")).toBe(
      "https://dash-sysadmin.ebrystore.my.id/admin",
    );
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/admin/orders")).toBeNull();
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/katalog")).toBe(
      "https://app.ebrystore.my.id/katalog",
    );

    expect(computePortalHostRedirect("studio-sys.ebrystore.my.id", "/")).toBe(
      "https://studio-sys.ebrystore.my.id/see/studio",
    );
    expect(computePortalHostRedirect("studio-sys.ebrystore.my.id", "/see/studio/render")).toBeNull();
    expect(computePortalHostRedirect("studio-sys.ebrystore.my.id", "/admin")).toBe(
      "https://dash-sysadmin.ebrystore.my.id/admin",
    );

    expect(computePortalHostRedirect("syssecurity-system.ebrystore.my.id", "/")).toBe(
      "https://syssecurity-system.ebrystore.my.id/as/see/securityserv",
    );
    expect(
      computePortalHostRedirect("syssecurity-system.ebrystore.my.id", "/as/see/securityserv/rules"),
    ).toBeNull();
    expect(computePortalHostRedirect("syssecurity-system.ebrystore.my.id", "/see/studio")).toBe(
      "https://studio-sys.ebrystore.my.id/see/studio",
    );

    // Subdomain Finance OS & Trenches terpisah total satu sama lain dan dari dash-sysadmin
    expect(computePortalHostRedirect("as-finance-system.ebrystore.my.id", "/")).toBe(
      "https://as-finance-system.ebrystore.my.id/as/finance-os",
    );
    expect(
      computePortalHostRedirect("as-finance-system.ebrystore.my.id", "/as/finance-os/dompet"),
    ).toBeNull();
    expect(
      computePortalHostRedirect("as-finance-system.ebrystore.my.id", "/as/trences"),
    ).toBe("https://trences-system.ebrystore.my.id/as/trences");
    expect(
      computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/as/finance-os"),
    ).toBe("https://as-finance-system.ebrystore.my.id/as/finance-os");

    expect(computePortalHostRedirect("trences-system.ebrystore.my.id", "/")).toBe(
      "https://trences-system.ebrystore.my.id/as/trences",
    );
    expect(
      computePortalHostRedirect("trences-system.ebrystore.my.id", "/as/trences/sniper"),
    ).toBeNull();
    expect(
      computePortalHostRedirect("trences-system.ebrystore.my.id", "/as/finance-os"),
    ).toBe("https://as-finance-system.ebrystore.my.id/as/finance-os");
  });

  it("tidak menyentuh localhost dev maupun apex ebrystore.my.id", () => {
    expect(computePortalHostRedirect("localhost:3000", "/admin")).toBeNull();
    expect(computePortalHostRedirect("127.0.0.1:3000", "/as/see/securityserv")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.my.id", "/")).toBeNull();
    expect(isIsolatedPortalHost("dash-sysadmin.ebrystore.my.id")).toBe(true);
    expect(isIsolatedPortalHost("studio-sys.ebrystore.my.id")).toBe(true);
    expect(isIsolatedPortalHost("syssecurity-system.ebrystore.my.id")).toBe(true);
    expect(isIsolatedPortalHost("as-finance-system.ebrystore.my.id")).toBe(true);
    expect(isIsolatedPortalHost("trences-system.ebrystore.my.id")).toBe(true);
    expect(isIsolatedPortalHost("app.ebrystore.my.id")).toBe(false);
  });

  it("menolak open-redirect dan mencegah eskalasi scope see ke admin/security", () => {
    expect(safeTargetPathForPortal("admin", "//evil.example/admin")).toBe("/admin");
    expect(safeTargetPathForPortal("admin", "https://evil.example/admin")).toBe("/admin");
    expect(safeTargetPathForPortal("studio", "/admin/orders")).toBe("/see/studio");
    expect(safeTargetPathForPortal("security", "/as/see/securityserv/alerts")).toBe(
      "/as/see/securityserv/alerts",
    );

    expect(isScopeAllowedForTargetPortal("see", "studio")).toBe(true);
    expect(isScopeAllowedForTargetPortal("see", "admin")).toBe(false);
    expect(isScopeAllowedForTargetPortal("see", "security")).toBe(false);
    expect(isScopeAllowedForTargetPortal("see", "finance")).toBe(false);
    expect(isScopeAllowedForTargetPortal("see", "trences")).toBe(false);
    expect(isScopeAllowedForTargetPortal("admin", "admin")).toBe(true);
    expect(isScopeAllowedForTargetPortal("admin", "studio")).toBe(true);
    expect(isScopeAllowedForTargetPortal("admin", "security")).toBe(true);
    expect(isScopeAllowedForTargetPortal("admin", "finance")).toBe(true);
    expect(isScopeAllowedForTargetPortal("admin", "trences")).toBe(true);
    expect(safeTargetPathForPortal("finance", "/as/trences")).toBe("/as/finance-os");
    expect(safeTargetPathForPortal("trences", "/as/finance-os")).toBe("/as/trences");
    expect(safeTargetPathForPortal("trences", "/as/trences/sniper?preset=safe")).toBe(
      "/as/trences/sniper?preset=safe",
    );
  });

  it("mengenkripsi dan mendekripsi payload handoff AES-256-GCM secara autentik (fail-closed saat diubah)", () => {
    const cipher = encryptHandoffSession({
      accessToken: "eyJ.test.access",
      refreshToken: "refresh-token-123",
    });
    expect(cipher.startsWith("v1:")).toBe(true);
    expect(cipher).not.toContain("eyJ.test.access");
    expect(cipher).not.toContain("refresh-token-123");

    const plain = decryptHandoffSession(cipher);
    expect(plain).toEqual({
      accessToken: "eyJ.test.access",
      refreshToken: "refresh-token-123",
    });

    // Tamper 1 karakter -> wajib gagal (null)
    const tampered = cipher.slice(0, -1) + (cipher.endsWith("A") ? "B" : "A");
    expect(decryptHandoffSession(tampered)).toBeNull();
  });
});
