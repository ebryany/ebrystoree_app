import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ADMIN_DIRS = [
  "src/routes/_authenticated/admin",
  "src/routes/see/as/socialadmin",
  "src/components/admin",
  "src/components/social-admin",
];

function collectAdminFiles(): Array<{ path: string; src: string }> {
  const out: Array<{ path: string; src: string }> = [];
  for (const dir of ADMIN_DIRS) {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".tsx")) continue;
      const full = join(dir, name);
      out.push({ path: full, src: readFileSync(full, "utf8") });
    }
  }
  return out;
}

describe("Admin Operational Cockpit Redesign - Anti-Slop, Dark Contrast & Safety Contracts", () => {
  const files = collectAdminFiles();

  it("eliminates all em dashes, AI-slop icons/animations, and off-palette Tailwind classes across all admin surfaces", () => {
    for (const file of files) {
      expect(file.src, `${file.path} contains em dash`).not.toContain("\u2014");
      expect(file.src, `${file.path} contains Sparkles`).not.toContain("Sparkles");
      expect(file.src, `${file.path} contains animate-bounce`).not.toContain("animate-bounce");
      expect(file.src, `${file.path} contains shadow-xl`).not.toContain("shadow-xl");
      expect(file.src, `${file.path} contains hardcoded off-palette color`).not.toMatch(
        /\b(?:bg|text|border|fill)-(?:amber|emerald|sky|slate|zinc|neutral|red)-[0-9]+\b/,
      );
    }
  });

  it("guards every text-warning-foreground usage against dark-mode contrast collapse", () => {
    for (const file of files) {
      const lines = file.src.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("text-warning-foreground")) continue;
        const safeSolidBg = /\bbg-warning\b/.test(line);
        const safeDarkOverride = line.includes("dark:text-warning");
        expect(
          safeSolidBg || safeDarkOverride,
          `${file.path}:${i + 1} uses text-warning-foreground without dark:text-warning or solid bg-warning`,
        ).toBe(true);
      }
    }
  });

  it("fixes invalid <EmptyRow> inside <TableBody> on chat.index and po.index", () => {
    for (const rel of [
      "src/routes/_authenticated/admin/chat.index.tsx",
      "src/routes/_authenticated/admin/po.index.tsx",
    ]) {
      const src = readFileSync(rel, "utf8");
      expect(src).toContain("AdminTableEmptyRow");
      expect(src).not.toMatch(/<TableBody>[\s\S]*?<EmptyRow/);
    }
  });

  it("enforces AlertDialog confirmation guards on topups approve, broadcast notification, and manual job trigger", () => {
    for (const rel of [
      "src/routes/_authenticated/admin/topups.tsx",
      "src/routes/_authenticated/admin/notifikasi.tsx",
      "src/routes/_authenticated/admin/jobs.tsx",
    ]) {
      const src = readFileSync(rel, "utf8");
      expect(src, `${rel} must use AlertDialog`).toContain("<AlertDialog");
    }
  });

  it("wires Command Palette, collapsible sidebar, theme switcher, Audit diff viewer, and removes internal jargon", () => {
    const shell = readFileSync("src/routes/_authenticated/admin/route.tsx", "utf8");
    expect(shell).toContain("AdminCommandPalette");
    expect(shell).toContain("ebrystore.theme");
    expect(shell).toContain("ebrystore.admin.sidebar.collapsed");

    const audit = readFileSync("src/routes/_authenticated/admin/audit.tsx", "utf8");
    expect(audit).toContain("before_json");
    expect(audit).toContain("after_json");
    expect(audit).toContain("<Sheet");

    const izin = readFileSync("src/routes/_authenticated/admin/izin.tsx", "utf8");
    expect(izin).not.toContain("Slice 2");

    const prim = readFileSync(
      "src/components/social-admin/social-admin-primitives.tsx",
      "utf8",
    );
    expect(prim).toContain("<h2 id={titleId}");
    expect(prim).not.toContain("<h1 id={titleId}");
  });
});
