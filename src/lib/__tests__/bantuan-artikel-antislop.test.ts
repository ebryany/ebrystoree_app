import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { extractArticleHeadings } from "@/components/ebry/article-content";

const readSrc = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), "utf8");

describe("Bantuan & Artikel Anti-Slop Redesign Contracts", () => {
  it("mengekstrak heading Markdown secara deterministik untuk Daftar Isi scrollspy", () => {
    const md = [
      "# Pembukaan **Penting**",
      "Paragraf pengantar.",
      "## Langkah `QRIS`",
      "### Sub-detail tidak masuk TOC",
      "## Langkah [QRIS](/bantuan)",
    ].join("\n");

    expect(extractArticleHeadings(md)).toEqual([
      { id: "pembukaan-penting", text: "Pembukaan Penting", level: 2 },
      { id: "langkah-qris", text: "Langkah QRIS", level: 3 },
      { id: "langkah-qris-2", text: "Langkah QRIS", level: 3 },
    ]);
  });

  it("bebas dari pola AI slop (em-dash, kotak dashed, placeholder template, dan uppercase lebar)", () => {
    const files = [
      "src/routes/bantuan.tsx",
      "src/routes/artikel.index.tsx",
      "src/routes/artikel.$slug.tsx",
      "src/styles/artikel-saas.css",
      "src/components/ebry/article-content.tsx",
      "src/components/ebry/share-bar.tsx",
    ];

    for (const file of files) {
      const src = readSrc(file);
      expect(src, `${file} tidak boleh mengandung em dash`).not.toContain("\u2014");
      expect(src, `${file} tidak boleh mengandung border-dashed`).not.toContain("border-dashed");
      expect(src, `${file} tidak boleh memakai ScrollLineMask`).not.toContain("ScrollLineMask");
      expect(src, `${file} tidak boleh memakai ImageIcon placeholder`).not.toContain("ImageIcon");
      expect(src, `${file} tidak boleh memakai ProductGridSkeleton`).not.toContain(
        "ProductGridSkeleton",
      );
      expect(src, `${file} tidak boleh memakai tracking uppercase AI`).not.toContain(
        "tracking-[0.12em]",
      );
    }
  });

  it("menjaga kontrak aksesibilitas modern-web-guidance dan tautan deep-link /bantuan tetap valid", () => {
    const bantuanSrc = readSrc("src/routes/bantuan.tsx");
    const artikelIdxSrc = readSrc("src/routes/artikel.index.tsx");
    const artikelSlugSrc = readSrc("src/routes/artikel.$slug.tsx");
    const articleContentSrc = readSrc("src/components/ebry/article-content.tsx");

    // /bantuan: Precision SaaS, native <details>/<summary>, ARIA tabs, vertical scrollspy, hash sync, fluid clamp, dvh
    expect(bantuanSrc).toContain('<PageShell tone="precision">');
    expect(bantuanSrc).toContain("<details");
    expect(bantuanSrc).toContain("<summary");
    expect(bantuanSrc).toContain('role="tablist"');
    expect(bantuanSrc).toContain('data-orientation="vertical"');
    expect(bantuanSrc).toContain("ebry-scrollspy-nav");
    expect(bantuanSrc).toContain("hashchange");
    expect(bantuanSrc).toMatch(/min-h-\[6[05]dvh\]/);
    expect(bantuanSrc).toContain("clamp(");
    expect(bantuanSrc).not.toContain("pintasan-topik-heading");

    // /artikel: Precision SaaS, infinite query pagination, editorial empty state tanpa EmptyState/PackageOpen, fluid clamp, container-query CSS
    expect(artikelIdxSrc).toContain('<PageShell tone="precision">');
    expect(artikelIdxSrc).toContain('@/styles/artikel-saas.css');
    expect(artikelIdxSrc).toContain("useSuspenseInfiniteQuery");
    expect(artikelIdxSrc).toContain("Muat artikel lainnya");
    expect(artikelIdxSrc).toContain("ArtikelIndexSkeleton");
    expect(artikelIdxSrc).not.toContain("<EmptyState");
    expect(artikelIdxSrc).not.toContain("PackageOpen");
    expect(artikelIdxSrc).not.toContain('fetchPriority="auto"');
    expect(artikelIdxSrc).toContain("min-h-[60dvh]");

    // Semua hash panduan di /artikel harus benar-benar ada sebagai id topik di /bantuan
    const hashMatches = Array.from(artikelIdxSrc.matchAll(/hash:\s*"([^"]+)"/g)).map((m) => m[1]);
    expect(hashMatches.length).toBeGreaterThanOrEqual(4);
    for (const hash of hashMatches) {
      expect(bantuanSrc, `Topik #${hash} harus ada di bantuan.tsx`).toContain(`id: "${hash}"`);
    }

    // /artikel/$slug: Precision SaaS PageShell + ReadingProgressBar + Daftar Isi desktop & mobile + sanitasi URL tetap aktif
    expect(artikelSlugSrc).toContain('<PageShell tone="precision">');
    expect(artikelSlugSrc).toContain("<ReadingProgressBar />");
    expect(artikelSlugSrc).toContain("extractArticleHeadings");
    expect(artikelSlugSrc).toContain('data-orientation="vertical"');
    expect(artikelSlugSrc).toContain("artikel-toc-disclosure");
    expect(articleContentSrc).toContain("isSafeUrl");
  });
});
