import { createFileRoute } from "@tanstack/react-router";
import { NataArticleDetailView } from "@/components/natagamestore/nata-article-detail-view";

export const Route = createFileRoute("/nata/artikel/$slug")({
  head: ({ params }) => ({
    meta: [
      {
        title: `${params.slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} | Artikel NataGamestore`,
      },
    ],
  }),
  component: function NataArticleSlugRoute() {
    const { slug } = Route.useParams();
    return <NataArticleDetailView slug={slug} />;
  },
});
