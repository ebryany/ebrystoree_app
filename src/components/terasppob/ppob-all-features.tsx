import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ChevronRight, ChevronUp, Search } from "lucide-react";

import type { PpobGroupKey } from "@/lib/terasppob";
import { cn } from "@/lib/utils";
import { PpobFeatureIcon, type PpobIconKey } from "./ppob-icons";

interface FeatureItem {
  id: string;
  label: string;
  icon: PpobIconKey;
  section: "prabayar" | "tagihan" | "hiburan";
  group?: PpobGroupKey;
  action?: "topup" | "riwayat" | "toko";
}

const ALL_FEATURES: FeatureItem[] = [
  { id: "pulsa", label: "Pulsa", icon: "pulsa", section: "prabayar", group: "pulsa" },
  { id: "data", label: "Paket Data", icon: "data", section: "prabayar", group: "data" },
  { id: "pln", label: "Token PLN", icon: "pln", section: "tagihan", group: "pln" },
  { id: "ewallet", label: "E-Wallet", icon: "ewallet", section: "tagihan", group: "ewallet" },
  { id: "topup", label: "Isi Saldo", icon: "topup", section: "tagihan", action: "topup" },
  { id: "riwayat", label: "Riwayat", icon: "riwayat", section: "tagihan", action: "riwayat" },
  { id: "games", label: "Top up Game", icon: "games", section: "hiburan", group: "games" },
  { id: "voucher", label: "Voucher", icon: "lainnya", section: "hiburan", group: "lainnya" },
  { id: "toko", label: "Ke Toko", icon: "toko", section: "hiburan", action: "toko" },
];

type FilterTab = "all" | "prabayar" | "tagihan" | "hiburan";

interface PpobAllFeaturesProps {
  loading: boolean;
  groupCounts: Record<PpobGroupKey, number>;
  groupDeals: Record<PpobGroupKey, boolean>;
  hiddenGroups?: PpobGroupKey[];
  onBack: () => void;
  onOpenGroup: (group: PpobGroupKey) => void;
  onOpenTopup: () => void;
  onOpenHistory: () => void;
}

function getTileTintClass(icon: PpobIconKey): string {
  switch (icon) {
    case "pulsa":
      return "ppob-tile-pulsa";
    case "data":
      return "ppob-tile-data";
    case "pln":
      return "ppob-tile-pln";
    case "ewallet":
      return "ppob-tile-ewallet";
    case "games":
      return "ppob-tile-games";
    case "lainnya":
      return "ppob-tile-lainnya";
    default:
      return "ppob-tile-neutral";
  }
}

/**
 * Layar "Semua fitur" bertema terang Light iOS 18 (pencarian, rekomendasi lipat, pil kategori, panel grup).
 */
export function PpobAllFeatures({
  loading: _loading,
  groupCounts,
  groupDeals,
  hiddenGroups = [],
  onBack,
  onOpenGroup,
  onOpenTopup,
  onOpenHistory,
}: PpobAllFeaturesProps) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [recOpen, setRecOpen] = useState(true);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hiddenSet = new Set(hiddenGroups);
    return ALL_FEATURES.filter((item) => {
      if (item.group && hiddenSet.has(item.group)) return false;
      if (tab !== "all" && item.section !== tab) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q);
    });
  }, [query, tab, hiddenGroups]);

  const sections: Array<{ key: "prabayar" | "tagihan" | "hiburan"; title: string }> = [
    { key: "prabayar", title: "Pulsa & Paket Data" },
    { key: "tagihan", title: "Pembayaran & Saldo" },
    { key: "hiburan", title: "Games & Hiburan" },
  ];

  const renderTile = (item: FeatureItem) => {
    const hasDeal = Boolean(item.group && groupCounts[item.group] > 0 && groupDeals[item.group]);
    const boxCls = cn(
      "ppob-surface-tile relative grid size-[56px] place-items-center rounded-[18px] transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0",
      getTileTintClass(item.icon),
    );
    const captionCls =
      "mt-2 line-clamp-2 text-center text-[12px] font-medium leading-[1.2] text-[var(--ppob-text)]";

    if (item.action === "riwayat") {
      return (
        <button
          key={item.id}
          type="button"
          onClick={onOpenHistory}
          className="group flex flex-col items-center focus-visible:outline-none"
        >
          <span className={boxCls}>
            <PpobFeatureIcon kind={item.icon} className="size-10" />
          </span>
          <span className={captionCls}>{item.label}</span>
        </button>
      );
    }
    if (item.action === "toko") {
      return (
        <Link
          key={item.id}
          to="/"
          className="group flex flex-col items-center focus-visible:outline-none"
        >
          <span className={boxCls}>
            <PpobFeatureIcon kind={item.icon} className="size-10" />
          </span>
          <span className={captionCls}>{item.label}</span>
        </Link>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          if (item.group) onOpenGroup(item.group);
          else if (item.action === "topup") onOpenTopup();
        }}
        className="group flex flex-col items-center focus-visible:outline-none"
      >
        <span className={boxCls}>
          <PpobFeatureIcon kind={item.icon} className="size-10" />
          {hasDeal ? <span className="ppob-icon-ribbon">Hemat</span> : null}
        </span>
        <span className={captionCls}>{item.label}</span>
      </button>
    );
  };

  return (
    <div className="ppob-screen-enter mx-auto w-full min-w-0 max-w-3xl px-4 pb-24 pt-[max(0.75rem,env(safe-area-inset-top))] lg:max-w-none lg:px-0 lg:pb-12 lg:pt-0">
      <div className="flex items-center gap-1 pb-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke Beranda TerasPPOB"
          className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-[var(--ppob-text)] transition-colors hover:bg-[var(--ppob-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
        </button>
        <h1 className="font-display text-xl font-bold tracking-tight text-[var(--ppob-text)]">
          Semua fitur
        </h1>
      </div>

      {/* Kolom Cari */}
      <search className="relative block">
        <label htmlFor="ppob-all-search" className="sr-only">
          Cari pembayaran
        </label>
        <Search
          className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-[var(--ppob-muted)]"
          aria-hidden="true"
        />
        <input
          id="ppob-all-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari pembayaran"
          className="h-11 w-full rounded-full border border-[var(--ppob-line-strong)] bg-[var(--ppob-field)] pl-11 pr-4 text-sm text-[var(--ppob-text)] outline-none placeholder:text-[var(--ppob-muted)] focus:border-[var(--ppob-select)]"
        />
      </search>

      {/* Rekomendasi buatmu (lipat seperti GoPay) */}
      {!query.trim() ? (
        <section className="ppob-surface-panel mt-4 rounded-[22px] p-4">
          <button
            type="button"
            onClick={() => setRecOpen((v) => !v)}
            aria-expanded={recOpen}
            className="flex w-full items-center gap-2.5 text-left focus-visible:outline-none"
          >
            <span className="grid size-7 place-items-center rounded-full bg-[var(--ppob-card)] text-[var(--ppob-muted)]">
              <ChevronUp
                className={cn("size-4 transition-transform", !recOpen && "rotate-180")}
                aria-hidden="true"
              />
            </span>
            <h2 className="font-display text-[15px] font-bold text-[var(--ppob-text)]">
              Rekomendasi buatmu
            </h2>
          </button>
          {recOpen ? (
            <div className="mt-4 grid grid-cols-4 gap-x-2 gap-y-4">
              {ALL_FEATURES.slice(0, 4).map(renderTile)}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Pil kategori horizontal */}
      <div className="mt-4 flex w-full min-w-0 gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(
          [
            { key: "all", label: "Semua" },
            { key: "prabayar", label: "Pulsa & Data" },
            { key: "tagihan", label: "Pembayaran" },
            { key: "hiburan", label: "Games & Hiburan" },
          ] as Array<{ key: FilterTab; label: string }>
        ).map((pill) => (
          <button
            key={pill.key}
            type="button"
            aria-pressed={tab === pill.key}
            onClick={() => setTab(pill.key)}
            className={cn(
              "min-h-10 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ppob-select)]",
              tab === pill.key
                ? "bg-[#0E7C71] text-white shadow-[0_2px_8px_rgba(14,124,113,0.22)]"
                : "border border-[var(--ppob-line)] bg-[var(--ppob-panel)] text-[var(--ppob-muted)] hover:text-[var(--ppob-text)]",
            )}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {/* Panel per kategori */}
      <div className="mt-3.5 space-y-3.5 lg:grid lg:grid-cols-3 lg:gap-5 lg:space-y-0">
        {sections.map((sec) => {
          const list = filtered.filter((f) => f.section === sec.key);
          if (list.length === 0) return null;
          return (
            <section
              key={sec.key}
              className="ppob-surface-panel rounded-[22px] p-4"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[var(--ppob-text)]">
                  {sec.title}
                </h2>
                <ChevronRight className="size-4 text-[var(--ppob-muted)]" aria-hidden="true" />
              </div>
              <div className="grid grid-cols-4 gap-x-2 gap-y-4">{list.map(renderTile)}</div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
