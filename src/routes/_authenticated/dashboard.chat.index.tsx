import { createFileRoute, Link } from "@tanstack/react-router";
import { MetaChatsCircleIcon } from "@/components/icons/meta-icons";

export const Route = createFileRoute("/_authenticated/dashboard/chat/")({
  head: () => ({
    meta: [
      { title: "Pesan | Ebrystore" },
      { name: "description", content: "Percakapan dengan toko dan tim Ebrystore." },
      { property: "og:title", content: "Pesan | Ebrystore" },
      { property: "og:description", content: "Riwayat percakapan dengan toko dan tim Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ChatPlaceholder,
});

function ChatPlaceholder() {
  return (
    <div className="grid h-full place-items-center bg-background p-6 text-center">
      <div className="max-w-xs">
        <MetaChatsCircleIcon className="mx-auto mb-3 size-7 text-muted-foreground/70" aria-hidden="true" />
        <h2 className="font-display text-lg font-semibold tracking-tight">Pilih percakapan</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Buka chat dari daftar untuk membaca dan membalas pesan.
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-x-3 text-sm font-semibold text-[#3B6300] dark:text-[#C6F432]">
          <Link to="/produk" className="inline-flex min-h-11 items-center rounded-md px-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Jelajahi produk</Link>
          <Link to="/layanan" className="inline-flex min-h-11 items-center rounded-md px-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Lihat jasa</Link>
        </div>
      </div>
    </div>
  );
}
