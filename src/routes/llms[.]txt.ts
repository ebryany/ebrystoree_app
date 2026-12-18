import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { createPublicClient } from "@/lib/supabase-public.server";
import { SITE_ORIGIN } from "@/lib/seo-url";

/**
 * Standar /llms.txt agar mesin pencari AI (ChatGPT Search, Perplexity, Google AI Overviews)
 * memahami struktur produk digital, jasa Escrow, TerasPPOB, dan dokumentasi resmi Ebrystore.
 */
export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: async () => {
        const origin = SITE_ORIGIN.replace(/\/+$/, "");
        let productLines: string[] = [];
        let serviceLines: string[] = [];
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const sb = createPublicClient() as any;
          const [prodQ, svcQ] = await Promise.all([
            sb
              .from("digital_products")
              .select("name, slug, price")
              .eq("status", "published")
              .is("deleted_at", null)
              .eq("is_test_data", false)
              .order("sold_count", { ascending: false })
              .limit(12),
            sb
              .from("services")
              .select("name, slug")
              .eq("status", "published")
              .is("deleted_at", null)
              .eq("is_test_data", false)
              .limit(10),
          ]);
          productLines = (prodQ.data ?? [])
            .filter((p: { slug?: string }) => Boolean(p.slug))
            .map(
              (p: { name: string; slug: string; price?: number }) =>
                `- [${p.name}](${origin}/produk/${p.slug}): Rp${Number(p.price ?? 0).toLocaleString("id-ID")}`,
            );
          serviceLines = (svcQ.data ?? [])
            .filter((s: { slug?: string }) => Boolean(s.slug))
            .map((s: { name: string; slug: string }) => `- [${s.name}](${origin}/layanan/${s.slug})`);
        } catch {
          // Fallback statis tetap rapi bila DB sementara sibuk
        }

        const body = [
          `# Ebrystore`,
          ``,
          `> Ebrystore adalah marketplace produk digital siap unduh, jasa seller dengan perlindungan Escrow otomatis, komunitas kreator Teras, serta layanan tagihan instan 24 jam (TerasPPOB) di Indonesia.`,
          ``,
          `## Halaman Utama`,
          `- [Beranda Ebrystore](${origin}/): Ringkasan ekosistem marketplace, escrow, dan katalog terverifikasi.`,
          `- [Katalog Produk Digital](${origin}/produk): Template, kode sumber, aset digital siap unduh instan.`,
          `- [Layanan Jasa & Escrow](${origin}/layanan): Pesan jasa seller & bantuan proyek dengan perlindungan dana rekber.`,
          `- [TerasPPOB 24 Jam](${origin}/terasppob): Pulsa, paket data, token PLN, dan top-up e-wallet otomatis.`,
          `- [Artikel & Panduan](${origin}/artikel): Panduan produk, tips kreator, dan pembaruan platform.`,
          `- [Pusat Bantuan](${origin}/bantuan): FAQ pembayaran QRIS, Escrow, pengunduhan, dan refund.`,
          ``,
          ...(productLines.length > 0 ? [`## Produk Digital Populer`, ...productLines, ``] : []),
          ...(serviceLines.length > 0 ? [`## Layanan Jasa Populer`, ...serviceLines, ``] : []),
          `## Sitemap & Kebijakan`,
          `- [Sitemap XML](${origin}/sitemap.xml)`,
          `- [Syarat & Ketentuan](${origin}/syarat-ketentuan)`,
          `- [Kebijakan Privasi](${origin}/kebijakan-privasi)`,
          `- [Kebijakan Refund](${origin}/kebijakan-refund)`,
        ].join("\n");

        return new Response(body, {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
