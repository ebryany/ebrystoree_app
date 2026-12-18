import { useMemo, useRef, useState } from "react";
import {
  MetaCaretDownIcon,
  MetaCheckIcon,
  MetaCloseIcon,
  MetaGlobeIcon,
  MetaSearchIcon,
} from "@/components/icons/meta-icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SUPPORTED_LANGUAGES, getLanguageOption } from "@/lib/i18n-catalog";
import { useVisitorI18n } from "@/lib/visitor-i18n";
import { cn } from "@/lib/utils";

export type LanguageSwitcherProps = {
  variant?: "header" | "drawer";
  onSelected?: () => void;
  className?: string;
};

export function LanguageSwitcher({
  variant = "header",
  onSelected,
  className,
}: LanguageSwitcherProps) {
  const { lang, option, source, country, autoLang, translating, setLanguage } = useVisitorI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const autoOption = useMemo(() => getLanguageOption(autoLang), [autoLang]);
  const isAutoMode = source !== "manual";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SUPPORTED_LANGUAGES;
    return SUPPORTED_LANGUAGES.filter(
      (item) =>
        item.nativeName.toLowerCase().includes(q) ||
        item.englishName.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.shortCode.toLowerCase().includes(q),
    );
  }, [query]);

  const handleSelect = (codeOrAuto: string) => {
    setOpen(false);
    setQuery("");
    void setLanguage(codeOrAuto);
    onSelected?.();
  };

  const pickerBody = (
    <div translate="no" data-no-translate="true" className="flex flex-col gap-2">
      <div className="relative">
        <MetaSearchIcon
          className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#5B5E66] dark:text-[#8A8F98]"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari bahasa (48 bahasa)..."
          aria-label="Cari bahasa"
          className="h-9 w-full rounded-lg border border-black/[0.1] bg-[#F6F6F4] pe-8 ps-8 text-xs text-[#0A0A0B] placeholder:text-[#737780] focus:border-black/30 focus:bg-white focus:outline-none dark:border-white/[0.1] dark:bg-[#16171A] dark:text-[#EDEDEF] dark:placeholder:text-[#7A7F89] dark:focus:border-white/25 dark:focus:bg-[#1B1D21]"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Hapus pencarian bahasa"
            className="absolute end-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-[#5B5E66] hover:bg-black/[0.06] hover:text-[#0A0A0B] dark:text-[#8A8F98] dark:hover:bg-white/[0.08] dark:hover:text-[#EDEDEF]"
          >
            <MetaCloseIcon className="size-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {!query.trim() ? (
        <button
          type="button"
          onClick={() => handleSelect("auto")}
          aria-pressed={isAutoMode}
          className={cn(
            "flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-start text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isAutoMode
              ? "border-[#3B6300]/30 bg-[#C6F432]/15 text-[#0A0A0B] dark:border-[#C6F432]/35 dark:bg-[#C6F432]/12 dark:text-[#EDEDEF]"
              : "border-black/[0.08] bg-[#F8F8F6] text-[#0A0A0B] hover:bg-black/[0.04] dark:border-white/[0.08] dark:bg-[#141518] dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]",
          )}
        >
          <span className="min-w-0">
            <span className="block font-semibold leading-tight">Otomatis sesuai lokasi</span>
            <span className="mt-0.5 block truncate text-[11px] text-[#5B5E66] dark:text-[#8A8F98]">
              {autoOption.nativeName}
              {country ? ` · ${country}` : ""}
            </span>
          </span>
          {isAutoMode ? (
            <MetaCheckIcon
              className="size-4 shrink-0 text-[#3B6300] dark:text-[#C6F432]"
              aria-hidden="true"
            />
          ) : (
            <span className="shrink-0 rounded-full border border-black/[0.1] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5B5E66] dark:border-white/[0.12] dark:text-[#8A8F98]">
              AUTO
            </span>
          )}
        </button>
      ) : null}

      <div
        className={cn(
          "flex flex-col gap-0.5 overflow-y-auto pe-0.5",
          variant === "drawer" ? "max-h-52" : "max-h-64",
        )}
      >
        {filtered.length === 0 ? (
          <p className="px-2.5 py-5 text-center text-xs text-[#5B5E66] dark:text-[#8A8F98]">
            Bahasa tidak ditemukan.
          </p>
        ) : (
          filtered.map((item) => {
            const selected = item.code === lang && !isAutoMode;
            const activeCurrent = item.code === lang;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => handleSelect(item.code)}
                aria-pressed={activeCurrent}
                className={cn(
                  "flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  activeCurrent
                    ? "bg-black/[0.06] text-[#0A0A0B] dark:bg-white/[0.08] dark:text-[#EDEDEF]"
                    : "text-[#0A0A0B] hover:bg-black/[0.04] dark:text-[#EDEDEF] dark:hover:bg-white/[0.05]",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold leading-tight">
                    {item.nativeName}
                  </span>
                  <span className="block truncate text-[11px] text-[#5B5E66] dark:text-[#8A8F98]">
                    {item.englishName}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded border border-black/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#5B5E66] dark:border-white/[0.1] dark:text-[#8A8F98]">
                    {item.shortCode}
                  </span>
                  {selected || activeCurrent ? (
                    <MetaCheckIcon
                      className="size-3.5 text-[#3B6300] dark:text-[#C6F432]"
                      aria-hidden="true"
                    />
                  ) : null}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  if (variant === "drawer") {
    return (
      <div translate="no" data-no-translate="true" className={cn("w-full", className)}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#5B5E66] dark:text-[#8A8F98]">Bahasa</span>
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            aria-label={`Pilih bahasa, saat ini ${option.nativeName}`}
            className="inline-flex min-h-10 max-w-[13.5rem] items-center gap-2 rounded-full border border-black/[0.12] bg-white px-3.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-white/[0.14] dark:bg-[#16171A] dark:text-[#EDEDEF] dark:hover:bg-[#1E2024]"
          >
            <MetaGlobeIcon className="size-4 shrink-0 text-[#0A0A0B] dark:text-[#C6F432]" aria-hidden="true" />
            <span className="truncate">{option.nativeName}</span>
            <span className="shrink-0 font-mono text-[10px] text-[#5B5E66] dark:text-[#8A8F98]">
              {option.shortCode}
            </span>
            <MetaCaretDownIcon
              className={cn(
                "size-3 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                open && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
        </div>

        {open ? (
          <div className="mt-2.5 rounded-xl border border-black/[0.1] bg-white p-2.5 shadow-sm dark:border-white/[0.1] dark:bg-[#111214]">
            {pickerBody}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          translate="no"
          data-no-translate="true"
          aria-label={`Pilih bahasa, saat ini ${option.nativeName}`}
          className={cn(
            "relative inline-flex h-10 items-center gap-1.5 rounded-full border border-black/[0.1] bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#0A0A0B] transition-colors hover:border-black/25 hover:bg-black/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-white/[0.1] dark:bg-[#111214] dark:text-[#EDEDEF] dark:hover:border-white/25 dark:hover:bg-white/[0.06]",
            className,
          )}
        >
          <MetaGlobeIcon
            className={cn(
              "size-4 shrink-0",
              lang !== "id" ? "text-[#3B6300] dark:text-[#C6F432]" : "text-[#5B5E66] dark:text-[#8A8F98]",
            )}
            aria-hidden="true"
          />
          <span className="font-mono text-[11px] tracking-tight">{option.shortCode}</span>
          {translating ? (
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-[#3B6300] animate-pulse dark:bg-[#C6F432]"
            />
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        aria-label="Pilih bahasa tampilan"
        translate="no"
        data-no-translate="true"
        className="w-72 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto rounded-xl border border-black/[0.1] bg-[#FFFFFF]/98 p-2.5 text-[#0A0A0B] shadow-[0_16px_40px_-16px_rgba(10,10,11,0.18)] backdrop-blur-xl motion-reduce:animate-none dark:border-white/[0.1] dark:bg-[#0E0F11]/98 dark:text-[#EDEDEF] dark:shadow-[0_18px_48px_-16px_rgba(0,0,0,0.7)]"
      >
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5B5E66] dark:text-[#8A8F98]">
            Bahasa · 48
          </span>
          {translating ? (
            <span className="text-[11px] font-medium text-[#3B6300] dark:text-[#C6F432]">
              Menerjemahkan...
            </span>
          ) : country ? (
            <span className="font-mono text-[10px] text-[#5B5E66] dark:text-[#8A8F98]">
              GEO {country}
            </span>
          ) : null}
        </div>
        {pickerBody}
      </PopoverContent>
    </Popover>
  );
}
