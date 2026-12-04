import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Briefcase,
  ClipboardList,
  Download,
  Heart,
  HelpCircle,
  LogOut,
  Moon,
  Package,
  ReceiptText,
  Settings,
  ShoppingBag,
  Store,
  Sun,
  UserRound,
  X,
} from "lucide-react";

import { useCart } from "@/lib/cart-store";
import { getCustomerSummary } from "@/lib/orders.functions";
import { getMyStore } from "@/lib/seller.functions";
import { getSocialBootstrap } from "@/lib/social-threads.functions";
import { SocialVerificationBadge } from "./social-verification-badge";
import { TerasUtilityStrip } from "./teras-utility-strip";
import { AuthorAvatar } from "./thread-card";

type TerasSocialDrawerContentProps = {
  titleId: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  isOperator: boolean;
  close: () => void;
  signOut: () => void;
};

/**
 * Laci menu samping kiri bergaya aplikasi sosial (X / Bluesky / Meta Threads)
 * khusus untuk rute Teras di layar mobile (`< md`).
 */
export function TerasSocialDrawerContent({
  titleId,
  displayName,
  email,
  avatarUrl,
  isOperator,
  close,
  signOut,
}: TerasSocialDrawerContentProps) {
  const fetchBootstrap = useServerFn(getSocialBootstrap);
  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchStore = useServerFn(getMyStore);
  const cart = useCart();

  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  const { data: bootstrap } = useQuery({
    queryKey: ["threads-bootstrap"],
    queryFn: () => fetchBootstrap(),
    staleTime: 60_000,
  });
  const { data: summary } = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchSummary({}),
    staleTime: 60_000,
  });
  const { data: storeData } = useQuery({
    queryKey: ["my-store"],
    queryFn: () => fetchStore({}),
    staleTime: 5 * 60_000,
  });

  const me = bootstrap?.me ?? null;
  const resolvedName = me?.displayName || displayName;
  const resolvedAvatar = me?.avatarUrl || avatarUrl;
  const resolvedHandle = me?.handle ? `@${me.handle}` : email;
  const storeActive = (storeData?.store as { status?: string } | null)?.status === "active";
  const pendingOrdersCount = (summary?.awaitingPayment ?? 0) + (summary?.activeOrders ?? 0);
  const entitlements = summary?.entitlements ?? 0;

  function toggleTheme() {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    setIsDark(next);
    try {
      window.localStorage.setItem("ebrystore.theme", next ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }

  const primaryRowClass =
    "ios-press flex min-h-11 items-center gap-3.5 rounded-xl px-3 text-[15px] font-semibold text-foreground transition-colors hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const secondaryRowClass =
    "ios-press flex min-h-10 items-center gap-3.5 rounded-xl px-3 text-[14px] font-medium text-foreground/80 transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-foreground dark:bg-[#0a0a0a]">
      {/* Header profil sosial bersih tanpa kotak border */}
      <div className="px-4 pb-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <Link
            to="/dashboard/profil"
            onClick={close}
            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Buka profil ${resolvedName}`}
          >
            <AuthorAvatar
              authorId={me?.id}
              displayName={resolvedName}
              avatarUrl={resolvedAvatar}
              size="rail"
            />
          </Link>
          <button
            type="button"
            onClick={close}
            aria-label="Tutup menu"
            autoFocus
            className="ios-press -mr-1 -mt-1 grid size-10 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-5" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <Link
          to="/dashboard/profil"
          onClick={close}
          className="mt-2.5 block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-center gap-1.5">
            <h2
              id={titleId}
              className="truncate font-display text-[17px] font-bold leading-snug tracking-tight text-foreground"
            >
              {resolvedName}
            </h2>
            {me?.verificationTier && me.verificationTier !== "none" ? (
              <SocialVerificationBadge
                tier={me.verificationTier}
                label={me.verificationLabel}
                size="xs"
              />
            ) : null}
          </div>
          <p className="truncate text-[13.5px] text-muted-foreground">{resolvedHandle}</p>

          {me ? (
            <div className="mt-2.5 flex items-center gap-3.5 text-[13px] text-muted-foreground">
              <span className="tabular-nums">
                <strong className="font-semibold text-foreground">{me.followingCount}</strong>{" "}
                Mengikuti
              </span>
              <span className="tabular-nums">
                <strong className="font-semibold text-foreground">{me.followersCount}</strong>{" "}
                Pengikut
              </span>
            </div>
          ) : null}
        </Link>
      </div>

      {/* Ringkasan saldo ringkas + Top up 1-tap (native dialog tetap aktif) */}
      <div className="border-y border-border/45 py-1.5">
        <TerasUtilityStrip />
      </div>

      {/* Daftar navigasi vertikal lapang ala X / Bluesky */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-2">
        <nav aria-label="Menu utama Teras" className="space-y-0.5">
          <Link to="/dashboard/profil" onClick={close} className={primaryRowClass}>
            <UserRound
              className="size-5 shrink-0 text-foreground/85"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>Profil</span>
          </Link>

          <Link to="/dashboard/disukai" onClick={close} className={primaryRowClass}>
            <Heart
              className="size-5 shrink-0 text-foreground/85"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>Disukai</span>
          </Link>

          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            onClick={close}
            className={primaryRowClass}
          >
            <ReceiptText
              className="size-5 shrink-0 text-foreground/85"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span className="flex-1">Pesanan</span>
            {pendingOrdersCount > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold tabular-nums text-primary-foreground">
                {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
              </span>
            ) : null}
          </Link>

          <Link to="/dashboard/produk-saya" onClick={close} className={primaryRowClass}>
            <Download
              className="size-5 shrink-0 text-foreground/85"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span className="flex-1">Produk dibeli</span>
            {entitlements > 0 ? (
              <span className="text-xs font-medium tabular-nums text-muted-foreground">
                {entitlements}
              </span>
            ) : null}
          </Link>

          <Link to="/keranjang" onClick={close} className={primaryRowClass}>
            <ShoppingBag
              className="size-5 shrink-0 text-foreground/85"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span className="flex-1">Keranjang</span>
            {cart.count > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1.5 text-[11px] font-bold tabular-nums text-background">
                {cart.count > 9 ? "9+" : cart.count}
              </span>
            ) : null}
          </Link>

          <Link to="/seller" onClick={close} className={primaryRowClass}>
            <Store
              className="size-5 shrink-0 text-foreground/85"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>{storeActive ? "Kelola Toko" : "Buka Toko"}</span>
          </Link>

          {isOperator ? (
            <Link to="/operator" onClick={close} className={primaryRowClass}>
              <ClipboardList
                className="size-5 shrink-0 text-foreground/85"
                strokeWidth={1.85}
                aria-hidden="true"
              />
              <span>Tugas operator</span>
            </Link>
          ) : null}
        </nav>

        <div className="mx-3 my-2.5 border-t border-border/45" role="separator" />

        <nav aria-label="Jelajahi dan pengaturan" className="space-y-0.5">
          <Link to="/produk" onClick={close} className={secondaryRowClass}>
            <Package
              className="size-[18px] shrink-0 text-muted-foreground"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>Katalog Produk</span>
          </Link>

          <Link to="/layanan" onClick={close} className={secondaryRowClass}>
            <Briefcase
              className="size-[18px] shrink-0 text-muted-foreground"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>Bantuan Tugas</span>
          </Link>

          <Link to="/dashboard/pengaturan" onClick={close} className={secondaryRowClass}>
            <Settings
              className="size-[18px] shrink-0 text-muted-foreground"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>Pengaturan &amp; Privasi</span>
          </Link>

          <Link to="/bantuan" onClick={close} className={secondaryRowClass}>
            <HelpCircle
              className="size-[18px] shrink-0 text-muted-foreground"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span>Pusat Bantuan</span>
          </Link>
        </nav>
      </div>

      {/* Footer laci: toggle Mode Gelap/Terang cepat + Keluar */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/45 px-3 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={isDark}
          className="ios-press inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] font-medium text-foreground/85 transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {isDark ? (
            <>
              <Sun className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
              <span>Mode terang</span>
            </>
          ) : (
            <>
              <Moon className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
              <span>Mode gelap</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={signOut}
          className="ios-press inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LogOut className="size-[17px]" strokeWidth={1.9} aria-hidden="true" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );
}
