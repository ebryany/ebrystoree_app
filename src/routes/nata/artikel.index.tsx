import { createFileRoute } from "@tanstack/react-router";
import { NataArticlesIndexView } from "@/components/natagamestore/nata-articles-index-view";

export const Route = createFileRoute("/nata/artikel/")({
  head: () => ({
    meta: [
      { title: "Artikel & Panduan Top-Up | NataGamestore" },
      {
        name: "description",
        content:
          "Panduan top-up game aman, tips hemat diamond, jadwal cut-off server, dan layanan PPOB otomatis 24 jam.",
      },
    ],
  }),
  component: () => <NataArticlesIndexView />,
});
