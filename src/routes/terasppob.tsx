import { createFileRoute } from "@tanstack/react-router";
import nataCss from "@/styles/natagamestore.css?url";
import { RouteError } from "@/components/route-fallback";
import { NataHomeView } from "@/components/natagamestore/nata-home-view";

export const Route = createFileRoute("/terasppob")({
  head: () => ({
    meta: [
      { title: "NataGamestore x TerasPPOB - Top-Up Game Instan & PPOB 24 Jam" },
      {
        name: "description",
        content:
          "Top-up game populer, voucher game, pulsa, paket data, token listrik PLN, dan saldo e-wallet otomatis 24 jam tanpa login dengan QRIS 0% biaya admin.",
      },
      { name: "theme-color", content: "#0b0e14" },
    ],
    links: [{ rel: "stylesheet", href: nataCss }],
  }),
  errorComponent: RouteError,
  component: () => <NataHomeView embeddedInEbrystore />,
});
