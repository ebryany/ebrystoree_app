import {
  useEffect,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { Link } from "@tanstack/react-router";
import { Button, type ButtonProps } from "@astryxdesign/core/Button";
import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";

import "@/components/home/home-astryx.css";

type RouterAdapterProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href?: string;
  to?: string;
  ref?: Ref<HTMLAnchorElement>;
  children?: ReactNode;
};

/**
 * Adapter router untuk Astryx `LinkProvider` & `<Button href>` di halaman Home:
 * - Hash anchor (`#...`), protokol eksternal (`http:`, `https:`, `mailto:`, `tel:`),
 *   atau tautan unduhan (`download`) dirender sebagai native `<a>`.
 * - Path internal (`/produk`, `/auth?mode=daftar`, `/layanan`, `/terasppob`, dll.)
 *   dirender memakai TanStack Router `<Link>` agar SPA navigation & SSR tetap mulus.
 */
export function HomeRouterLink({
  href,
  to: _ignoredTo,
  download,
  children,
  ...rest
}: RouterAdapterProps) {
  if (!href) {
    return <a {...rest}>{children}</a>;
  }

  const isNativeAnchor =
    Boolean(download) ||
    href.startsWith("#") ||
    href.startsWith("mailto:") ||
    href.startsWith("tel:") ||
    href.startsWith("http://") ||
    href.startsWith("https://");

  if (isNativeAnchor) {
    return (
      <a href={href} download={download} {...rest}>
        {children}
      </a>
    );
  }

  const queryIndex = href.indexOf("?");
  if (queryIndex >= 0) {
    const pathname = href.slice(0, queryIndex) || "/";
    const params = Object.fromEntries(new URLSearchParams(href.slice(queryIndex + 1)).entries());
    return (
      <Link to={pathname as never} search={params as never} {...(rest as Record<string, unknown>)}>
        {children}
      </Link>
    );
  }

  return (
    <Link to={href as never} {...(rest as Record<string, unknown>)}>
      {children}
    </Link>
  );
}

/**
 * Sinkronkan mode Light / Dark Astryx dengan class `.dark` milik Ebrystore.
 * Default SSR selalu `"light"` agar tidak terjadi hydration mismatch.
 */
function useDocumentDarkMode(): "light" | "dark" {
  const [mode, setMode] = useState<"light" | "dark">("light");

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const sync = () => setMode(root.classList.contains("dark") ? "dark" : "light");
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return mode;
}

/**
 * Provider Astryx terisolasi untuk halaman beranda (`/`).
 * Memastikan seluruh tombol, kartu, segmented control, divider, dan badge
 * memakai satu sistem desain Astryx Neutral yang diselaraskan ke palet Ink-Teal Ebrystore.
 */
export function HomeAstryxProvider({ children }: { children: ReactNode }) {
  const mode = useDocumentDarkMode();
  return (
    <div className="ebry-home-astryx" data-home-mode={mode}>
      <Theme theme={neutralTheme} mode={mode}>
        <LinkProvider component={HomeRouterLink}>{children}</LinkProvider>
      </Theme>
    </div>
  );
}

export type HomeActionButtonProps = ButtonProps & {
  download?: string | boolean;
};

/**
 * Wrapper tipis atas Astryx `<Button>` yang juga meneruskan atribut `download`
 * untuk tautan APK Android secara aman dan konsisten.
 */
export function HomeButton({ download, as, href, ...props }: HomeActionButtonProps) {
  const extraProps = download !== undefined ? ({ download } as Record<string, unknown>) : undefined;
  return <Button {...props} href={href} as={as ?? (href ? HomeRouterLink : undefined)} {...extraProps} />;
}
