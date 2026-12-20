import { describe, expect, it } from "vitest";

import {
  computePortalHostRedirect,
  isIsolatedPortalHost,
  isTrustedPortalHandoffUrl,
  safeTargetPathForPortal,
} from "../portal-domains";
import {
  decryptHandoffSession,
  encryptHandoffSession,
  isScopeAllowedForTargetPortal,
} from "../portal-handoff.server";

describe("Isolasi Subdomain Portal Internal ebrystore.com & Transisi Legacy ebrystore.my.id", () => {
  it("mengarahkan jalur dashboard dari ebrystore.com ke subdomain masing-masing", () => {
    expect(computePortalHostRedirect("ebrystore.com", "/admin")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/admin/orders", "?tab=paid")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin/orders?tab=paid",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/see/as/socialadmin")).toBe(
      "https://dash-sysadmin.ebrystore.com/see/as/socialadmin",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/see/studio")).toBe(
      "https://studio-sys.ebrystore.com/see/studio",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/see/studio/ide")).toBe(
      "https://studio-sys.ebrystore.com/see/studio/ide",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/as/see/securityserv/rules")).toBe(
      "https://syssecurity-system.ebrystore.com/as/see/securityserv/rules",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/as/finance-os")).toBe(
      "https://as-finance-system.ebrystore.com/as/finance-os",
    );
    expect(computePortalHostRedirect("ebrystore.com", "/as/trences/sniper")).toBe(
      "https://trences-system.ebrystore.com/as/trences/sniper",
    );
  });

  it("membiarkan halaman login, API, serverFn, dan toko publik di ebrystore.com berjalan normal", () => {
    expect(computePortalHostRedirect("ebrystore.com", "/")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.com", "/katalog")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.com", "/dashboard")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.com", "/as/feb/auth/admin")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.com", "/see/masuk")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.com", "/api/public/payments/webhook")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.com", "/_serverFn/test")).toBeNull();
  });

  it("mengarahkan alias www/app dan host legacy *.ebrystore.my.id ke ebrystore.com sambil mempertahankan webhook API", () => {
    expect(computePortalHostRedirect("www.ebrystore.com", "/katalog", "?q=ebook")).toBe(
      "https://ebrystore.com/katalog?q=ebook",
    );
    expect(computePortalHostRedirect("app.ebrystore.com", "/")).toBe("https://ebrystore.com/");
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/")).toBe("https://ebrystore.com/");
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/katalog")).toBe(
      "https://ebrystore.com/katalog",
    );
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/admin/orders")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin/orders",
    );
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin",
    );
    expect(computePortalHostRedirect("studio-sys.ebrystore.my.id", "/see/studio")).toBe(
      "https://studio-sys.ebrystore.com/see/studio",
    );
    expect(computePortalHostRedirect("syssecurity-system.ebrystore.my.id", "/")).toBe(
      "https://syssecurity-system.ebrystore.com/as/see/securityserv",
    );
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.my.id", "/as/feb/auth/admin")).toBe(
      "https://dash-sysadmin.ebrystore.com/as/feb/auth/admin",
    );

    // Zero-downtime webhook & API continuity di domain lama
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/api/public/payments/webhook/sennpayy")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/api/public/suppliers/webhook/digiflazz")).toBeNull();
    expect(computePortalHostRedirect("app.ebrystore.my.id", "/_serverFn/test")).toBeNull();

    // Handoff hanya boleh ke domain kanonis *.ebrystore.com
    expect(isTrustedPortalHandoffUrl("https://dash-sysadmin.ebrystore.com/as/portal-handoff?code=abc")).toBe(true);
    expect(isTrustedPortalHandoffUrl("https://dash-sysadmin.ebrystore.my.id/as/portal-handoff?code=abc")).toBe(false);
  });

  it("mengarahkan root `/` pada setiap subdomain internal ke beranda portalnya dan memisahkan rute silang", () => {
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.com", "/")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin",
    );
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.com", "/admin/orders")).toBeNull();
    expect(computePortalHostRedirect("dash-sysadmin.ebrystore.com", "/katalog")).toBe(
      "https://ebrystore.com/katalog",
    );

    expect(computePortalHostRedirect("studio-sys.ebrystore.com", "/")).toBe(
      "https://studio-sys.ebrystore.com/see/studio",
    );
    expect(computePortalHostRedirect("studio-sys.ebrystore.com", "/see/studio/render")).toBeNull();
    expect(computePortalHostRedirect("studio-sys.ebrystore.com", "/admin")).toBe(
      "https://dash-sysadmin.ebrystore.com/admin",
    );

    expect(computePortalHostRedirect("syssecurity-system.ebrystore.com", "/")).toBe(
      "https://syssecurity-system.ebrystore.com/as/see/securityserv",
    );
    expect(
      computePortalHostRedirect("syssecurity-system.ebrystore.com", "/as/see/securityserv/rules"),
    ).toBeNull();
    expect(computePortalHostRedirect("syssecurity-system.ebrystore.com", "/see/studio")).toBe(
      "https://studio-sys.ebrystore.com/see/studio",
    );

    // Subdomain Finance OS & Trenches terpisah total satu sama lain dan dari dash-sysadmin
    expect(computePortalHostRedirect("as-finance-system.ebrystore.com", "/")).toBe(
      "https://as-finance-system.ebrystore.com/as/finance-os",
    );
    expect(
      computePortalHostRedirect("as-finance-system.ebrystore.com", "/as/finance-os/dompet"),
    ).toBeNull();
    expect(
      computePortalHostRedirect("as-finance-system.ebrystore.com", "/as/trences"),
    ).toBe("https://trences-system.ebrystore.com/as/trences");
    expect(
      computePortalHostRedirect("dash-sysadmin.ebrystore.com", "/as/finance-os"),
    ).toBe("https://as-finance-system.ebrystore.com/as/finance-os");

    expect(computePortalHostRedirect("trences-system.ebrystore.com", "/")).toBe(
      "https://trences-system.ebrystore.com/as/trences",
    );
    expect(
      computePortalHostRedirect("trences-system.ebrystore.com", "/as/trences/sniper"),
    ).toBeNull();
    expect(
      computePortalHostRedirect("trences-system.ebrystore.com", "/as/finance-os"),
    ).toBe("https://as-finance-system.ebrystore.com/as/finance-os");
  });

  it("tidak menyentuh localhost dev maupun apex ebrystore.my.id", () => {
    expect(computePortalHostRedirect("localhost:3000", "/admin")).toBeNull();
    expect(computePortalHostRedirect("127.0.0.1:3000", "/as/see/securityserv")).toBeNull();
    expect(computePortalHostRedirect("ebrystore.my.id", "/")).toBeNull();
    expect(isIsolatedPortalHost("dash-sysadmin.ebrystore.com")).toBe(true);
    expect(isIsolatedPortalHost("studio-sys.ebrystore.com")).toBe(true);
    expect(isIsolatedPortalHost("syssecurity-system.ebrystore.com")).toBe(true);
    expect(isIsolatedPortalHost("as-finance-system.ebrystore.com")).toBe(true);
    expect(isIsolatedPortalHost("trences-system.ebrystore.com")).toBe(true);
    expect(isIsolatedPortalHost("ebrystore.com")).toBe(false);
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

    // Tamper 1 karakter di tengah ciphertext -> wajib gagal (null)
    const mid = Math.floor(cipher.length / 2);
    const tampered = cipher.slice(0, mid) + (cipher[mid] === "A" ? "B" : "A") + cipher.slice(mid + 1);
    expect(decryptHandoffSession(tampered)).toBeNull();
  });
});
