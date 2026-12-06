import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  extractTestimonialStoragePath,
  formatProofDateId,
  isSafeTestimonialImageUrl,
  normalizeStoredTestimonialProofs,
  testimonialProofInputSchema,
  toPublicTestimonialProof,
} from "@/lib/testimonial-proofs";

const VALID_UUID_A = "10000000-0000-4000-8000-000000000001";
const VALID_UUID_B = "10000000-0000-4000-8000-000000000002";
const VALID_IMG = `/api/public/catalog-image/testimonials/proofs/${VALID_UUID_A}.webp`;

describe("Bukti Testimoni Ebrystore (validation, security, admin & Home contracts)", () => {
  it("validates testimonial image URLs and isolates storage path extraction to testimonials/proofs/", () => {
    expect(isSafeTestimonialImageUrl(VALID_IMG)).toBe(true);
    expect(isSafeTestimonialImageUrl("https://cdn.example.com/proof.png")).toBe(true);
    expect(isSafeTestimonialImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeTestimonialImageUrl("data:image/png;base64,abc")).toBe(false);
    expect(isSafeTestimonialImageUrl("http://insecure.example.com/a.jpg")).toBe(false);
    expect(isSafeTestimonialImageUrl("/api/public/catalog-image/../secret.png")).toBe(false);
    expect(isSafeTestimonialImageUrl("https://user:pass@example.com/a.png")).toBe(false);

    expect(extractTestimonialStoragePath(VALID_IMG)).toBe(
      `testimonials/proofs/${VALID_UUID_A}.webp`,
    );
    expect(
      extractTestimonialStoragePath(`/api/public/catalog-image/branding/home/${VALID_UUID_A}.png`),
    ).toBeNull();
    expect(extractTestimonialStoragePath("https://cdn.example.com/proof.png")).toBeNull();
  });

  it("enforces strict Zod input validation for admin testimonial creation", () => {
    const valid = testimonialProofInputSchema.parse({
      customerName: "Rizky Pratama",
      customerRole: "Pembeli Terverifikasi",
      productName: "CapCut Pro 1 Bulan",
      category: "produk",
      channel: "whatsapp",
      rating: 5,
      quote: "Respon cepat dan langsung aktif.",
      imageUrl: VALID_IMG,
      proofDate: "2026-12-06",
      isFeatured: true,
      isActive: true,
      sortOrder: 1,
    });
    expect(valid.customerName).toBe("Rizky Pratama");
    expect(valid.rating).toBe(5);

    // Reject unknown field (.strict())
    expect(() =>
      testimonialProofInputSchema.parse({
        customerName: "Rizky",
        productName: "CapCut Pro",
        imageUrl: VALID_IMG,
        injectedField: true,
      }),
    ).toThrow();

    // Reject unsafe URL and out-of-range rating
    expect(() =>
      testimonialProofInputSchema.parse({
        customerName: "Rizky",
        productName: "CapCut Pro",
        imageUrl: "javascript:alert(1)",
        rating: 5,
      }),
    ).toThrow();

    expect(() =>
      testimonialProofInputSchema.parse({
        customerName: "Rizky",
        productName: "CapCut Pro",
        imageUrl: VALID_IMG,
        rating: 6,
      }),
    ).toThrow();
  });

  it("normalizes, sorts featured-first, and projects only public-safe fields", () => {
    const normalized = normalizeStoredTestimonialProofs([
      {
        id: VALID_UUID_A,
        customer_name: "Budi",
        product_name: "Template Skripsi",
        category: "produk",
        channel: "chat_toko",
        rating: 4,
        quote: "Rapi",
        image_url: VALID_IMG,
        proof_date: "2026-12-05",
        is_featured: false,
        is_active: true,
        sort_order: 1,
        created_at: "2026-12-05T08:00:00Z",
        updated_at: "2026-12-05T08:00:00Z",
      },
      {
        id: VALID_UUID_B,
        customer_name: "Aulia",
        product_name: "Jasa Website",
        category: "jasa",
        channel: "whatsapp",
        rating: 5,
        quote: "Mantap sekali",
        image_url: VALID_IMG,
        proof_date: "2026-12-06",
        is_featured: true,
        is_active: true,
        sort_order: 5,
        created_at: "2026-12-06T08:00:00Z",
        updated_at: "2026-12-06T08:00:00Z",
      },
      // Malformed / unsafe entry must be dropped
      {
        id: "bad-entry-1234",
        customer_name: "Attacker",
        product_name: "XSS",
        image_url: "javascript:alert(1)",
      },
    ]);

    expect(normalized).toHaveLength(2);
    expect(normalized[0].id).toBe(VALID_UUID_B);
    expect(normalized[1].id).toBe(VALID_UUID_A);

    const projected = toPublicTestimonialProof(normalized[0]);
    expect(projected).toEqual({
      id: VALID_UUID_B,
      customerName: "Aulia",
      customerRole: "",
      productName: "Jasa Website",
      category: "jasa",
      channel: "whatsapp",
      rating: 5,
      quote: "Mantap sekali",
      imageUrl: VALID_IMG,
      proofDate: "2026-12-06",
      isFeatured: true,
    });
    expect("updated_at" in projected).toBe(false);
    expect("is_active" in projected).toBe(false);
    expect(formatProofDateId("2026-12-06")).toContain("2026");
  });

  it("enforces fail-closed RBAC, private system_settings storage, EXIF-stripping upload, and Modern Web Guidance Home UI contracts", () => {
    const fnSrc = readFileSync("src/lib/testimonial-proofs.functions.ts", "utf8");
    const serverSrc = readFileSync("src/lib/testimonial-proofs.server.ts", "utf8");
    const navSrc = readFileSync("src/lib/admin-nav.ts", "utf8");
    const adminPageSrc = readFileSync("src/routes/_authenticated/admin/testimoni.tsx", "utf8");
    const homeSectionSrc = readFileSync("src/components/home/testimonial-proof-section.tsx", "utf8");
    const homeRouteSrc = readFileSync("src/routes/index.tsx", "utf8");

    expect(fnSrc).toContain("requireSupabaseAuth");
    expect(fnSrc).toContain('assertPermission(context, permission)');
    expect(fnSrc).toContain('"settings.website.view"');
    expect(fnSrc).toContain('"settings.website.update"');
    expect(fnSrc).toContain("enforceRateLimit");
    expect(fnSrc).toContain('persistCatalogImage(data.data, "testimonials/proofs")');
    expect(fnSrc).toContain("writeAudit");

    expect(serverSrc).toContain("is_public: false");
    expect(serverSrc).toContain("clearPublicTestimonialProofsCache");

    expect(navSrc).toContain('to: "/admin/testimoni"');
    expect(navSrc).toContain('label: "Bukti Testimoni"');

    expect(adminPageSrc).toContain('createFileRoute("/_authenticated/admin/testimoni")');
    expect(adminPageSrc).toContain('useCan("settings.website.view")');
    expect(adminPageSrc).toContain('useCan("settings.website.update")');
    expect(adminPageSrc).toContain("uploadRemote={handleRemoteUpload}");
    expect(adminPageSrc).not.toContain("\u2014");

    expect(homeSectionSrc).toContain("Bukti Testimoni Ebrystore");
    expect(homeSectionSrc).toContain("<dialog");
    expect(homeSectionSrc).toContain("dialog.showModal()");
    expect(homeSectionSrc).not.toContain('role="dialog"');
    expect(homeSectionSrc).not.toContain("aria-modal");
    expect(homeSectionSrc).toContain('loading="lazy"');
    expect(homeSectionSrc).not.toContain('fetchpriority="low"');
    expect(homeSectionSrc).not.toContain("\u2014");

    expect(homeRouteSrc).toContain("homeTestimonialProofsQuery");
    expect(homeRouteSrc).toContain("<TestimonialProofSection />");
  });
});
