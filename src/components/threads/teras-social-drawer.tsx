import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import {
  MetaBriefcaseIcon,
  MetaCartIcon,
  MetaClipboardIcon,
  MetaCloseIcon,
  MetaDownloadIcon,
  MetaHeartIcon,
  MetaHelpIcon,
  MetaMobileIcon,
  MetaMoonIcon,
  MetaPackageIcon,
  MetaReceiptIcon,
  MetaSettingsIcon,
  MetaSignOutIcon,
  MetaStoreIcon,
  MetaSunIcon,
  MetaUserIcon,
} from "@/components/icons/meta-icons";
import { useCart } from "@/lib/cart-store";
import { getCustomerSummary } from "@/lib/orders.functions";
import { getMyStore } from "@/lib/seller.functions";
import { getSocialBootstrap } from "@/lib/social-threads.functions";
import { cn } from "@/lib/utils";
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
 * Laci menu samping kiri bergaya SaaS Dark Precision × Meta Sosial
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
  const pathname = useRouterState({ select: (s) => s.location.pathname });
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

  const rowCls = (active: boolean) =>
    cn(
      "ios-press flex min-h-11 items-center gap-3.5 rounded-xl px-3 text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      active
        ? "bg-black/[0.05] text-[#0A0A0B] dark:bg-white/[0.07] dark:text-[#C6F432]"
        : "text-[#0A0A0B] hover:bg-black/[0.03] dark:text-[#EDEDEF] dark:hover:bg-white/[0.04]",
    );

  const secondaryRowClass =
    "ios-press flex min-h-10 items-center gap-3.5 rounded-xl px-3 text-[13px] font-medium text-[#5B5E66] transition-colors hover:bg-black/[0.03] hover:text-[#0A0A0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:text-[#8A8F98] dark:hover:bg-white/[0.04] dark:hover:text-[#EDEDEF]";

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#FBFBFA] text-[#0A0A0B] dark:bg-[#08090A] dark:text-[#EDEDEF]">
      {/* Header profil sosial presisi */}
      <div className="px-4 pb-3.5 pt-4">
        <div className="flex items-start justify-between gap-2">
          <Link
            to="/dashboard/profil"
            onClick={close}
            className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
            className="ios-press grid size-10 place-items-center rounded-full border border-black/[0.12] text-[#5B5E66] transition-colors hover:bg-black/[0.04] hover:text-[#0A0A0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.12] dark:text-[#8A8F98] dark:hover:bg-white/[0.06] dark:hover:text-[#EDEDEF]"
          >
            <MetaCloseIcon className="size-4" weight="bold" aria-hidden="true" />
          </button>
        </div>

        <Link
          to="/dashboard/profil"
          onClick={close}
          className="mt-3 block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <div className="flex items-center gap-1.5">
            <h2
              id={titleId}
              className="truncate font-display text-[17px] font-bold leading-snug tracking-[-0.025em] text-[#0A0A0B] dark:text-[#EDEDEF]"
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
          <p className="truncate font-mono text-xs text-[#5B5E66] dark:text-[#8A8F98]">
            {resolvedHandle}
          </p>

          {me ? (
            <div className="mt-2.5 flex items-center gap-4 text-[12.5px] text-[#5B5E66] dark:text-[#8A8F98]">
              <span className="tabular-nums">
                <strong className="font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">
                  {me.followingCount}
                </strong>{" "}
                Mengikuti
              </span>
              <span className="tabular-nums">
                <strong className="font-semibold text-[#0A0A0B] dark:text-[#EDEDEF]">
                  {me.followersCount}
                </strong>{" "}
                Pengikut
              </span>
            </div>
          ) : null}
        </Link>
      </div>

      {/* Ringkasan saldo ringkas + Top up 1-tap (native dialog tetap aktif) */}
      <div className="border-y border-black/[0.08] py-1.5 dark:border-white/[0.08]">
        <TerasUtilityStrip />
      </div>

      {/* Daftar navigasi vertikal Meta-style dual-state icons */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-2.5">
        <nav aria-label="Menu utama Teras" className="space-y-0.5">
          <Link
            to="/dashboard/profil"
            onClick={close}
            className={rowCls(pathname.startsWith("/dashboard/profil"))}
          >
            <MetaUserIcon
              active={pathname.startsWith("/dashboard/profil")}
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span>Profil</span>
          </Link>

          <Link
            to="/dashboard/disukai"
            onClick={close}
            className={rowCls(pathname.startsWith("/dashboard/disukai"))}
          >
            <MetaHeartIcon
              active={pathname.startsWith("/dashboard/disukai")}
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span>Disukai</span>
          </Link>

          <Link
            to="/dashboard/pesanan"
            search={{ filter: "all" }}
            onClick={close}
            className={rowCls(pathname.startsWith("/dashboard/pesanan"))}
          >
            <MetaReceiptIcon
              active={pathname.startsWith("/dashboard/pesanan")}
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span className="flex-1">Pesanan</span>
            {pendingOrdersCount > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#C6F432] px-1.5 text-[11px] font-bold tabular-nums text-[#08090A]">
                {pendingOrdersCount > 9 ? "9+" : pendingOrdersCount}
              </span>
            ) : null}
          </Link>

          <Link
            to="/dashboard/produk-saya"
            onClick={close}
            className={rowCls(pathname.startsWith("/dashboard/produk-saya"))}
          >
            <MetaDownloadIcon
              active={pathname.startsWith("/dashboard/produk-saya")}
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span className="flex-1">Produk dibeli</span>
            {entitlements > 0 ? (
              <span className="font-mono text-xs font-medium tabular-nums text-[#5B5E66] dark:text-[#8A8F98]">
                {entitlements}
              </span>
            ) : null}
          </Link>

          <Link
            to="/dashboard/keranjang"
            onClick={close}
            className={rowCls(
              pathname.startsWith("/dashboard/keranjang") || pathname.startsWith("/keranjang"),
            )}
          >
            <MetaCartIcon
              active={
                pathname.startsWith("/dashboard/keranjang") || pathname.startsWith("/keranjang")
              }
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span className="flex-1">Keranjang</span>
            {cart.count > 0 ? (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#C6F432] px-1.5 text-[11px] font-bold tabular-nums text-[#08090A]">
                {cart.count > 9 ? "9+" : cart.count}
              </span>
            ) : null}
          </Link>

          <Link to="/terasppob" onClick={close} className={rowCls(pathname.startsWith("/terasppob"))}>
            <MetaMobileIcon
              active={pathname.startsWith("/terasppob")}
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span>TerasPPOB 24 jam</span>
          </Link>

          <Link to="/seller" onClick={close} className={rowCls(pathname.startsWith("/seller"))}>
            <MetaStoreIcon
              active={pathname.startsWith("/seller")}
              className="size-5 shrink-0"
              aria-hidden="true"
            />
            <span>{storeActive ? "Kelola Toko" : "Buka Toko"}</span>
          </Link>

          {isOperator ? (
            <Link to="/operator" onClick={close} className={rowCls(pathname.startsWith("/operator"))}>
              <MetaClipboardIcon
                active={pathname.startsWith("/operator")}
                className="size-5 shrink-0"
                aria-hidden="true"
              />
              <span>Tugas operator</span>
            </Link>
          ) : null}
        </nav>

        <div
          className="mx-3 my-3 border-t border-black/[0.08] dark:border-white/[0.08]"
          role="separator"
        />

        <nav aria-label="Jelajahi dan pengaturan" className="space-y-0.5">
          <Link to="/produk" onClick={close} className={secondaryRowClass}>
            <MetaPackageIcon className="size-[18px] shrink-0" aria-hidden="true" />
            <span>Katalog Produk</span>
          </Link>

          <Link to="/layanan" onClick={close} className={secondaryRowClass}>
            <MetaBriefcaseIcon className="size-[18px] shrink-0" aria-hidden="true" />
            <span>Bantuan Tugas</span>
          </Link>

          <Link to="/dashboard/pengaturan" onClick={close} className={secondaryRowClass}>
            <MetaSettingsIcon className="size-[18px] shrink-0" aria-hidden="true" />
            <span>Pengaturan &amp; Privasi</span>
          </Link>

          <Link to="/bantuan" onClick={close} className={secondaryRowClass}>
            <MetaHelpIcon className="size-[18px] shrink-0" aria-hidden="true" />
            <span>Pusat Bantuan</span>
          </Link>
        </nav>
      </div>

      {/* Footer laci: toggle Mode Gelap/Terang cepat + Keluar */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-black/[0.08] bg-[#F4F4F2]/75 px-3 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] dark:border-white/[0.08] dark:bg-[#0D0E10]">
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={isDark}
          className="ios-press inline-flex min-h-10 items-center gap-2 rounded-full border border-black/[0.12] bg-white px-3.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#16171A] dark:text-[#EDEDEF] dark:hover:bg-[#1E2024]"
        >
          {isDark ? (
            <>
              <MetaSunIcon className="size-4 text-[#C6F432]" active aria-hidden="true" />
              <span>Mode terang</span>
            </>
          ) : (
            <>
              <MetaMoonIcon className="size-4 text-[#0A0A0B]" active aria-hidden="true" />
              <span>Mode gelap</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={signOut}
          className="ios-press inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#5B5E66] transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:text-[#8A8F98]"
        >
          <MetaSignOutIcon className="size-4" aria-hidden="true" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );
}
