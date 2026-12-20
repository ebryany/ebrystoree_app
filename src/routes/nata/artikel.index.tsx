import { createFileRoute } from "@tanstack/react-router";
import { NataArticlesIndexView } from "@/components/natagamestore/nata-articles-index-view";

export const Route = createFileRoute("/nata/artikel/")({
  component: () => <NataArticlesIndexView />,
});
