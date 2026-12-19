import { createFileRoute, Link } from "@tanstack/react-router";
import { MessageSquare } from "@/components/icons/lucide-compat";

export const Route = createFileRoute("/_authenticated/seller/chat/")({
  head: () => ({
    meta: [
      { title: "Chat Pelanggan | Seller Ebrystore" },
      { name: "description", content: "Pertanyaan pelanggan tentang produk dan jasa Anda." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SellerChatPlaceholder,
});

function SellerChatPlaceholder() {
  return (
    <div className="grid h-full place-items-center bg-background p-6 text-center">
      <div className="max-w-xs">
        <MessageSquare className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden="true" />
        <h2 className="font-display text-lg font-semibold tracking-tight">Pilih percakapan</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Buka chat pelanggan dari daftar untuk membaca dan membalas pesan. Ketik{" "}
          <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-xs text-foreground">
            /
          </kbd>{" "}
          di kolom balas untuk template cepat.
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-3 text-sm font-medium text-primary">
          <Link
            to="/seller/produk"
            className="inline-flex min-h-11 items-center rounded-md px-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Kelola produk
          </Link>
          <Link
            to="/seller/pesanan"
            className="inline-flex min-h-11 items-center rounded-md px-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Lihat pesanan
          </Link>
        </div>
      </div>
    </div>
  );
}
