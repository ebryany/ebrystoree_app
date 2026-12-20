import { createFileRoute } from "@tanstack/react-router";
import { NataLoginPageView } from "@/components/natagamestore/nata-login-page-view";

export const Route = createFileRoute("/nata/masuk")({
  component: () => <NataLoginPageView />,
});
