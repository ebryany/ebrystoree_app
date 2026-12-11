import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  STORY_CANVAS_PRESETS,
  STORY_MAX_ACTIVE_PER_DAY,
  STORY_MAX_IMAGE_BYTES,
  STORY_MAX_STICKERS,
  STORY_MAX_VIDEO_BYTES,
  STORY_MAX_VIDEO_DURATION_SEC,
  STORY_REACTIONS,
  formatStoryRemainingTime,
  isStoryMediaPathOwned,
  sanitizeStoryStickers,
  sanitizeStoryTextStyle,
} from "../social-stories.shared";

const ROOT = resolve(process.cwd());

function readRel(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

describe("Story Teras Fase 1: shared helpers & batas domain", () => {
  it("menegakkan batas ukuran, durasi, dan kuota sesuai keputusan pemilik", () => {
    expect(STORY_MAX_ACTIVE_PER_DAY).toBe(10);
    expect(STORY_MAX_IMAGE_BYTES).toBe(3 * 1024 * 1024);
    expect(STORY_MAX_VIDEO_BYTES).toBe(15 * 1024 * 1024);
    expect(STORY_MAX_VIDEO_DURATION_SEC).toBe(30);
    expect(STORY_CANVAS_PRESETS.length).toBe(5);
    expect(STORY_REACTIONS.length).toBe(6);
  });

  it("memvalidasi kepemilikan media_path secara ketat (tolak traversal & user lain)", () => {
    const uid = "11111111-2222-3333-4444-555555555555";
    const fileId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

    expect(isStoryMediaPathOwned(`${uid}/${fileId}.jpg`, uid)).toBe(true);
    expect(isStoryMediaPathOwned(`${uid}/${fileId}.mp4`, uid)).toBe(true);
    expect(isStoryMediaPathOwned(`${uid}/${fileId}.webm`, uid)).toBe(true);
    expect(isStoryMediaPathOwned(`${uid}/${fileId}.webp`, uid)).toBe(true);

    // Tolak user lain, traversal, SVG/HTML, dan pola non-UUID
    expect(
      isStoryMediaPathOwned(`99999999-2222-3333-4444-555555555555/${fileId}.jpg`, uid),
    ).toBe(false);
    expect(isStoryMediaPathOwned(`${uid}/../${fileId}.jpg`, uid)).toBe(false);
    expect(isStoryMediaPathOwned(`${uid}/${fileId}.svg`, uid)).toBe(false);
    expect(isStoryMediaPathOwned(`${uid}/${fileId}.html`, uid)).toBe(false);
    expect(isStoryMediaPathOwned(`${uid}/custom-name.jpg`, uid)).toBe(false);
  });

  it("mensanitasi stiker Story: menolak skema javascript:, membatasi maks 4 stiker & opsi polling", () => {
    const res = sanitizeStoryStickers([
      { type: "link", label: "XSS", url: "javascript:alert(1)" },
      { type: "link", label: "HTTP tidak aman", url: "http://example.com" },
      { type: "link", label: "Aman", url: "https://ebrystore.my.id/produk" },
      { type: "poll", question: "Pilih tema?", options: ["Ink Teal", "Obsidian", ""] },
      { type: "voucher", title: "Diskon", code: "teras20", hint: "Hari ini" },
      { type: "mention", handle: "@Admin_Teras" },
      { type: "voucher", title: "Kelima", code: "EXTRA" },
    ]);

    // Hanya maksimal 4 entri pertama yang diproses, dan yang tidak valid dibuang
    expect(res.length).toBeLessThanOrEqual(STORY_MAX_STICKERS);
    expect(res.some((s) => s.type === "link" && s.url.startsWith("javascript:"))).toBe(false);
    expect(res.some((s) => s.type === "link" && s.url.startsWith("http://"))).toBe(false);
    expect(res).toContainEqual({
      type: "link",
      label: "Aman",
      url: "https://ebrystore.my.id/produk",
    });
    expect(res).toContainEqual({
      type: "poll",
      question: "Pilih tema?",
      options: ["Ink Teal", "Obsidian"],
    });
  });

  it("mensanitasi textStyle dan memformat sisa waktu tayang Story", () => {
    expect(sanitizeStoryTextStyle(null)).toBeNull();
    expect(sanitizeStoryTextStyle({ preset: "neon_fake", font: "comic", align: "right" })).toEqual({
      preset: "ink_teal",
      font: "display",
      align: "center",
    });
    expect(sanitizeStoryTextStyle({ preset: "amber_sand", font: "mono", align: "left" })).toEqual({
      preset: "amber_sand",
      font: "mono",
      align: "left",
    });

    const base = Date.parse("2026-12-11T00:00:00Z");
    expect(formatStoryRemainingTime("2026-12-10T23:59:00Z", base)).toBe("berakhir");
    expect(formatStoryRemainingTime("2026-12-11T00:25:00Z", base)).toBe("tersisa 25m");
    expect(formatStoryRemainingTime("2026-12-11T05:00:00Z", base)).toBe("tersisa 5j");
  });
});

describe("Story Teras Fase 1: keamanan SQL, proxy media fail-closed, cron & UI anti-slop", () => {
  it("migrasi SQL menerapkan bucket privat 15MB, RLS, REVOKE ALL, SECURITY DEFINER & explicit realtime", () => {
    const sql = readRel("supabase/migrations/20261211120000_teras_stories.sql");
    expect(sql).toContain("'social-stories'");
    expect(sql).toContain("15728640");
    expect(sql).not.toContain("image/svg+xml");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toMatch(/REVOKE ALL ON TABLE[\s\S]+public\.social_stories[\s\S]+public\.social_story_poll_votes[\s\S]+FROM PUBLIC, anon, authenticated/);
    expect(sql).not.toMatch(/GRANT\s+SELECT\s+ON\s+public\.social_story_poll_votes/i);
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path = public");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.record_social_story_view");
    expect(sql).toContain("TO service_role");
    expect(sql).toContain("(SELECT auth.uid())");
    expect(sql).toMatch(/ALTER PUBLICATION supabase_realtime\s+ADD TABLE public\.social_stories\s*\(/);
  });

  it("proxy media Story bersifat default-deny, fail-closed 503/404, HMAC token & CSP sandbox", () => {
    const proxy = readRel("src/routes/api/public/social-story.$.tsx");
    expect(proxy).toContain("verifyStoryMediaToken");
    expect(proxy).toContain("status: 503");
    expect(proxy).toContain("no-store");
    expect(proxy).toContain('Content-Security-Policy": "default-src \'none\'; sandbox"');
    expect(proxy).toContain("deleted_at");
    expect(proxy).toContain("moderated_at");
    expect(proxy).toContain("expires_at");
    expect(proxy).toContain("private, max-age=30, must-revalidate");
  });

  it("cron cleanup Story dilindungi authorizeInternalCronRequest, cek removeErr & HMAC token memakai timingSafeEqual", () => {
    const cron = readRel("src/routes/api/public/jobs/social-story-cleanup.ts");
    expect(cron).toContain("authorizeInternalCronRequest");
    expect(cron).toContain("scheduled_job_runs");
    expect(cron).toContain("removeErr");

    const tokenMod = readRel("src/lib/story-media-token.server.ts");
    expect(tokenMod).toContain("timingSafeEqual");
    expect(tokenMod).toContain("createHmac");

    const fns = readRel("src/lib/social-stories.functions.ts");
    expect(fns).toContain("canViewerAccessStory");
    expect(fns).not.toContain(".inputValidator(");
  });

  it("UI Story Teras memakai native <dialog>, kontrol Jeda WCAG, dan bebas em-dash AI slop", () => {
    const files = [
      "src/lib/social-stories.shared.ts",
      "src/lib/social-stories.functions.ts",
      "src/lib/story-media-token.server.ts",
      "src/components/threads/teras-brand.tsx",
      "src/components/threads/teras-story-composer.tsx",
      "src/components/threads/teras-story-viewer.tsx",
      "src/components/threads/teras-story-tray.tsx",
    ];
    for (const rel of files) {
      const src = readRel(rel);
      expect(src, `${rel} tidak boleh mengandung em-dash`).not.toContain("\u2014");
    }

    const composer = readRel("src/components/threads/teras-story-composer.tsx");
    expect(composer).toContain("<dialog");
    expect(composer).toContain("showModal()");
    expect(composer).toContain('closedby: "any"');
    expect(composer).not.toContain('role="dialog"');
    expect(composer).not.toContain("aria-modal");
    expect(composer).toContain("URL.createObjectURL");

    const viewer = readRel("src/components/threads/teras-story-viewer.tsx");
    expect(viewer).toContain("<dialog");
    expect(viewer).toContain("showModal()");
    expect(viewer).toContain("prefers-reduced-motion: reduce");
    expect(viewer).toContain("Jeda Story");
    expect(viewer).toContain("safeExternalHref");
    expect(viewer).not.toContain('role="dialog"');

    const tray = readRel("src/components/threads/teras-story-tray.tsx");
    expect(tray).toContain("TerasStoryRing");
    expect(tray).toContain("Catatan 24j");
    expect(tray).toContain("TerasStoryIcon");
  });
});
