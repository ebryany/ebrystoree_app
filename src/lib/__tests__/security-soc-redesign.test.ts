import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Security SOC Command Center redesign contracts", () => {
  const routeSrc = readFileSync("src/routes/as/see/securityserv/route.tsx", "utf8");
  const indexSrc = readFileSync("src/routes/as/see/securityserv/index.tsx", "utf8");
  const socUiSrc = readFileSync("src/components/security-soc/soc-ui.tsx", "utf8");
  const eventsSrc = readFileSync("src/routes/as/see/securityserv/events.tsx", "utf8");
  const stylesSrc = readFileSync("src/styles.css", "utf8");

  it("menggunakan signature ink-teal sidebar, collapsible rail, dan portal switcher dropdown", () => {
    expect(routeSrc).toContain("bg-sidebar text-sidebar-foreground");
    expect(routeSrc).toContain("SIDEBAR_STORAGE_KEY");
    expect(routeSrc).toContain("<DropdownMenu>");
    expect(routeSrc).toContain('aria-current={isActive ? "page" : undefined}');
    expect(routeSrc).toContain("<span>Menu</span>");
  });

  it("menjaga theme toggle selaras color-scheme meta dan sinkronisasi antar-tab", () => {
    expect(routeSrc).toContain('meta[name="color-scheme"]');
    expect(routeSrc).toContain('window.addEventListener("storage", onStorage)');
    expect(routeSrc).toContain("window.localStorage.removeItem(THEME_STORAGE_KEY)");
  });

  it("memiliki posture gauge, timeline interaktif non-hover-only, dan error state", () => {
    expect(indexSrc).toContain("function PostureRing");
    expect(indexSrc).toContain("setSelectedTsSec");
    expect(indexSrc).toContain("aria-pressed={isSelected}");
    expect(indexSrc).toContain("<SocErrorState");
    expect(indexSrc).toContain("DOMAIN_ROUTE_MAP");
  });

  it("menerapkan tabel responsif container-query dengan semantic caption & scope", () => {
    expect(stylesSrc).toContain("container-type: inline-size;");
    expect(stylesSrc).toContain("@container (width < 640px)");
    expect(stylesSrc).toContain("content: attr(data-label);");
    expect(indexSrc).toContain('<caption className="sr-only">');
    expect(indexSrc).toContain('scope="col"');
    expect(eventsSrc).toContain('<label htmlFor={severityId}');
    expect(eventsSrc).toContain('<label htmlFor={statusId}');
  });

  it("command palette mendukung navigasi keyboard penuh (ArrowDown/ArrowUp/Enter)", () => {
    expect(socUiSrc).toContain('e.key === "ArrowDown"');
    expect(socUiSrc).toContain('e.key === "ArrowUp"');
    expect(socUiSrc).toContain("aria-activedescendant");
  });
});
