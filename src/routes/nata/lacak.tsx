import { createFileRoute } from "@tanstack/react-router";
import { NataTrackView } from "@/components/natagamestore/nata-track-view";

export const Route = createFileRoute("/nata/lacak")({
  head: () => ({
    meta: [{ title: "Lacak Pesanan | NataGamestore" }],
  }),
  component: () => <NataTrackView />,
});
