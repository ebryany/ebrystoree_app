import { createFileRoute, Outlet } from "@tanstack/react-router";
import nataCss from "@/styles/natagamestore.css?url";
import { getNataBrandPublic } from "@/lib/natagamestore/storefront.functions";
import { DEFAULT_NATA_BRAND_SETTINGS } from "@/lib/natagamestore/types";

export const Route = createFileRoute("/nata")({
  loader: () => getNataBrandPublic(),
  staleTime: 60_000,
  head: ({ loaderData }) => {
    const b = loaderData ?? DEFAULT_NATA_BRAND_SETTINGS;
    return {
      meta: [
        { title: b.seo_title || `${b.brand_name} - Top-Up Game Instan 24 Jam` },
        { name: "description", content: b.seo_description },
        { name: "author", content: b.brand_name },
        { name: "apple-mobile-web-app-title", content: b.brand_name },
        { name: "twitter:title", content: b.seo_title || b.brand_name },
        { name: "twitter:description", content: b.seo_description },
        ...(b.seo_og_image_url ? [{ name: "twitter:image", content: b.seo_og_image_url }] : []),
        ...(b.seo_keywords ? [{ name: "keywords", content: b.seo_keywords }] : []),
        { name: "theme-color", content: "#08090a" },
        { property: "og:title", content: b.seo_title || b.brand_name },
        { property: "og:description", content: b.seo_description },
        { property: "og:site_name", content: b.brand_name },
        { property: "og:type", content: "website" },
        ...(b.seo_og_image_url ? [{ property: "og:image", content: b.seo_og_image_url }] : []),
      ],
      links: [
        { rel: "stylesheet", href: nataCss },
        ...(b.favicon_url ? [{ rel: "icon", href: b.favicon_url }] : []),
      ],
    };
  },
  component: () => <Outlet />,
});
