import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useQuery: (opts?: { initialData?: unknown }) => ({
    data: opts?.initialData ?? null,
    isPending: false,
    error: null,
  }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: () => vi.fn(),
  createServerFn: () => {
    const builder: {
      validator: () => typeof builder;
      handler: () => () => null;
    } = {
      validator: () => builder,
      handler: () => () => null,
    };
    return builder;
  },
}));

vi.mock("@/hooks/use-session", () => ({
  useSession: () => ({ user: null, session: null, loading: false }),
}));

import {
  computePlatformRatingSummary,
  formatRelativeTimeId,
  maskPublicBuyerName,
  sanitizePublicOrderItemTitle,
  submitPlatformRatingSchema,
} from "@/lib/community-proof";
import { PlatformRatingSection } from "@/components/home/platform-rating-section";

describe("Community Proof: Privacy Masking & PII Stripping", () => {
  it("masks buyer full names without leaking surnames, emails, or phone numbers", () => {
    expect(maskPublicBuyerName("Febryanto Pratama")).toBe("Febryanto P.");
    expect(maskPublicBuyerName("siti nurhaliza putri")).toBe("Siti N.");
    expect(maskPublicBuyerName("andi")).toBe("Andi");
    expect(maskPublicBuyerName("user@example.com")).toBe("Pembeli Ebrystore");
    expect(maskPublicBuyerName("081234567890")).toBe("Pembeli Ebrystore");
    expect(maskPublicBuyerName("   ")).toBe("Pembeli Ebrystore");
    expect(maskPublicBuyerName(null)).toBe("Pembeli Ebrystore");
  });

  it("strips phone numbers, PLN meter IDs, emails, and HTML from public order titles while preserving denominations", () => {
    expect(sanitizePublicOrderItemTitle("Token PLN 20.000 (530000123456)", "ppob")).toBe(
      "Token PLN 20.000",
    );
    expect(sanitizePublicOrderItemTitle("Pulsa Telkomsel 10.000 ke 081234567890", "ppob")).toBe(
      "Pulsa Telkomsel 10.000",
    );
    expect(sanitizePublicOrderItemTitle("Template <b>Landing Page</b> Pro", "product")).toBe(
      "Template bLanding Page/b Pro",
    );
    expect(sanitizePublicOrderItemTitle("081234567890", "ppob")).toBe("Produk TerasPPOB");
    expect(sanitizePublicOrderItemTitle("buyer@mail.com", "service")).toBe("Jasa Seller Ebrystore");
    expect(sanitizePublicOrderItemTitle(null, "product")).toBe("Produk Digital Ebrystore");
  });

  it("formats relative Indonesian timestamps safely", () => {
    const now = Date.parse("2026-12-15T12:00:00.000Z");
    expect(formatRelativeTimeId("2026-12-15T11:59:10.000Z", now)).toBe("Baru saja");
    expect(formatRelativeTimeId("2026-12-15T11:42:00.000Z", now)).toBe("18 menit lalu");
    expect(formatRelativeTimeId("2026-12-15T09:00:00.000Z", now)).toBe("3 jam lalu");
    expect(formatRelativeTimeId("2026-12-13T12:00:00.000Z", now)).toBe("2 hari lalu");
    expect(formatRelativeTimeId("2026-11-01T12:00:00.000Z", now)).toBe("Baru-baru ini");
  });
});

describe("Community Proof: Public Platform Rating Validation & Security", () => {
  it("accepts clean public rating input, strips HTML brackets, and deduplicates tags", () => {
    const parsed = submitPlatformRatingSchema.parse({
      rating: 5,
      reviewerName: "  Raka <Pratama>  ",
      reviewerRole: "  Pembeli Digital ",
      comment: "Transaksi cepat dan <escrow> aman banget!",
      tags: ["transaksi_cepat", "escrow_aman", "transaksi_cepat"],
    });
    expect(parsed.rating).toBe(5);
    expect(parsed.reviewerName).toBe("Raka Pratama");
    expect(parsed.reviewerRole).toBe("Pembeli Digital");
    expect(parsed.comment).toBe("Transaksi cepat dan escrow aman banget!");
    expect(parsed.tags).toEqual(["transaksi_cepat", "escrow_aman"]);
  });

  it("rejects out-of-range ratings, invalid tags, and spoofed server-only fields (.strict())", () => {
    expect(() =>
      submitPlatformRatingSchema.parse({ rating: 0, reviewerName: "Budi" }),
    ).toThrow();
    expect(() =>
      submitPlatformRatingSchema.parse({ rating: 6, reviewerName: "Budi" }),
    ).toThrow();
    expect(() =>
      submitPlatformRatingSchema.parse({ rating: 4.5, reviewerName: "Budi" }),
    ).toThrow();
    expect(() =>
      submitPlatformRatingSchema.parse({ rating: 5, reviewerName: "A" }),
    ).toThrow();
    // Anti privilege/status spoofing: klien tidak boleh menyisipkan isVerifiedBuyer atau userId
    expect(() =>
      submitPlatformRatingSchema.parse({
        rating: 5,
        reviewerName: "Budi",
        isVerifiedBuyer: true,
      }),
    ).toThrow();
    expect(() =>
      submitPlatformRatingSchema.parse({
        rating: 5,
        reviewerName: "Budi",
        tags: ["tag_palsu"],
      }),
    ).toThrow();
  });

  it("computes accurate rating summary, average, verified count, and 5..1 distribution", () => {
    const summary = computePlatformRatingSummary([
      { rating: 5, isVerifiedBuyer: true },
      { rating: 5, isVerifiedBuyer: false },
      { rating: 4, isVerifiedBuyer: true },
    ]);
    expect(summary.total).toBe(3);
    expect(summary.verifiedCount).toBe(2);
    expect(summary.average).toBe(4.7);
    expect(summary.distribution[0]).toEqual({ star: 5, count: 2, percent: 67 });
    expect(summary.distribution[1]).toEqual({ star: 4, count: 1, percent: 33 });
    expect(summary.distribution[4]).toEqual({ star: 1, count: 0, percent: 0 });
  });

  it("enforces RLS, least-privilege column grants (no ip_hash/user_id leak), and fail-closed rate limit", () => {
    const sql = readFileSync("supabase/migrations/20261215120000_platform_ratings.sql", "utf8");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON TABLE public.platform_ratings FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("CONSTRAINT uq_platform_ratings_user_id UNIQUE (user_id)");
    expect(sql).toContain("SET search_path = ''");

    // Pastikan kolom sensitif ip_hash dan user_id tidak masuk klausa GRANT SELECT
    const grantBlock = sql.slice(sql.indexOf("GRANT SELECT"), sql.indexOf("ON TABLE public.platform_ratings TO anon"));
    expect(grantBlock).not.toContain("ip_hash");
    expect(grantBlock).not.toContain("user_id");

    const rlSrc = readFileSync("src/lib/rate-limit.server.ts", "utf8");
    expect(rlSrc).toContain('"platform.rating.public"');
    const failClosedSlice = rlSrc.slice(rlSrc.indexOf("FAIL_CLOSED_BUCKETS"));
    expect(failClosedSlice).toContain('"platform.rating.public"');
  });
});

describe("Community Proof: SSR, Modern Web Guidance & Anti-Slop Contracts", () => {
  it("renders honest empty state without fake scores when no platform ratings exist", () => {
    const html = renderToStaticMarkup(<PlatformRatingSection initialData={null} />);
    const visibleText = html.replace(/<[^>]*>/g, " ");
    expect(html).toContain('id="rating-ebrystore"');
    expect(html).toContain("Belum ada rating publik");
    expect(html).toContain("Beri rating Ebrystore");
    expect(html).not.toContain("<meter");
    expect(visibleText).not.toMatch(/\b4\.9\b|\b5\.0\s*\/\s*5\.0\b/);
    expect(html).not.toContain('aria-roledescription="carousel"');
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("\u2014");
    expect(visibleText).not.toMatch(/\bAnda\b/);
  });

  it("renders semantic <meter> stars, interactive <input type='range'>, verified badges, and distribution when populated", () => {
    const items = [
      {
        id: "r-1",
        reviewerName: "Nadia Putri",
        reviewerRole: "Pembeli Produk Digital",
        rating: 5,
        comment: "Checkout cepat lewat QRIS dan file langsung bisa diunduh.",
        tags: ["transaksi_cepat", "escrow_aman"] as ("transaksi_cepat" | "escrow_aman")[],
        isVerifiedBuyer: true,
        createdAt: "2026-12-15T10:00:00.000Z",
        updatedAt: "2026-12-15T10:00:00.000Z",
      },
      {
        id: "r-2",
        reviewerName: "Bima K.",
        reviewerRole: null,
        rating: 4,
        comment: "TerasPPOB stabil untuk beli token PLN malam hari.",
        tags: ["ppob_instan"] as "ppob_instan"[],
        isVerifiedBuyer: false,
        createdAt: "2026-12-15T08:00:00.000Z",
        updatedAt: "2026-12-15T08:00:00.000Z",
      },
    ];
    const html = renderToStaticMarkup(
      <PlatformRatingSection
        initialData={{
          summary: computePlatformRatingSummary(items),
          items,
          myRating: null,
          setupPending: false,
          error: null,
        }}
      />,
    );

    expect(html).toContain("<meter");
    expect(html).toContain('type="range"');
    expect(html).toContain('closedby="any"');
    expect(html).toContain("4.5");
    expect(html).toContain("2 rating");
    expect(html).toContain("1 pembeli terverifikasi");
    expect(html).toContain("Nadia Putri");
    expect(html).toContain("Terverifikasi");
    expect(html).toContain("Transaksi Cepat");
    expect(html).not.toContain("\u2014");
    expect(html).not.toMatch(/\bAnda\b/);
  });

  it("adheres to Modern Web Guidance for persistent-toast-notifications and rating CSS without AI slop", () => {
    const toastSrc = readFileSync("src/components/home/live-order-scroll-toast.tsx", "utf8");
    expect(toastSrc).toContain('popover="manual"');
    expect(toastSrc).toContain('popoverTargetAction="hide"');
    expect(toastSrc).toContain('role="region"');
    expect(toastSrc).toContain("dialog[open]");
    expect(toastSrc).toContain("ariaNotify");
    expect(toastSrc).not.toContain("\u2014");
    expect(toastSrc).not.toContain("Sparkles");

    const ratingSrc = readFileSync("src/components/home/platform-rating-section.tsx", "utf8");
    expect(ratingSrc).toContain("<meter");
    expect(ratingSrc).toContain('type="range"');
    expect(ratingSrc).toContain("aria-valuetext");
    expect(ratingSrc).toContain("showModal()");
    expect(ratingSrc).not.toContain("\u2014");
    expect(ratingSrc).not.toContain("Sparkles");
    expect(ratingSrc).not.toContain("MyPay");

    const cssSrc = readFileSync("src/styles.css", "utf8");
    expect(cssSrc).toContain("@supports not (width: attr(value type(<number>), 0))");
    expect(cssSrc).toContain("forced-colors: active");
    expect(cssSrc).toContain("transition-behavior: allow-discrete;");
    expect(cssSrc).toContain(".ebry-order-toast[popover]");
  });
});
