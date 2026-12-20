import { createFileRoute } from "@tanstack/react-router";
import { NataHomeView } from "@/components/natagamestore/nata-home-view";

export const Route = createFileRoute("/nata/")({
  component: () => <NataHomeView />,
});
