import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/nata-live")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { liveStream } = await import("@/lib/natagamestore/live.server");
        return liveStream(request);
      },
    },
  },
});
