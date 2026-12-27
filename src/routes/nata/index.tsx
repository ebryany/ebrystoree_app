import { createFileRoute } from "@tanstack/react-router";
import { NataHomeCounterView } from "@/components/natagamestore/nata-home-counter-view";

export const Route = createFileRoute("/nata/")({
  component: () => <NataHomeCounterView />,
});
