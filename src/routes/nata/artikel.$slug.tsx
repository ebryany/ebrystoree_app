import { createFileRoute } from "@tanstack/react-router";
import { NataArticleDetailView } from "@/components/natagamestore/nata-article-detail-view";

export const Route = createFileRoute("/nata/artikel/$slug")({
  component: function NataArticleSlugRoute() {
    const { slug } = Route.useParams();
    return <NataArticleDetailView slug={slug} />;
  },
});
