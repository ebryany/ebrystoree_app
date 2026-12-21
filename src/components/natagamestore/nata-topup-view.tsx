import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  Plus,
  QrCode,
  ShieldCheck,
  Tag,
  Wallet,
  Zap,
} from "@/components/icons/lucide-compat";
import {
  createNataGuestOrder,
  getNataGameDetail,
  inquireNataPlnTarget,
  previewNataVoucher,
} from "@/lib/natagamestore/storefront.functions";
import {
  combineGameTarget,
  formatIdr,
  isValidIndonesianWhatsapp,
  resolveNataHref,
  saveLocalNataOrder,
  type NataPaymentMethod,
  type NataPublicSku,
} from "@/lib/natagamestore/types";
import { detectIndonesianCarrier, matchesDetectedCarrier } from "@/lib/terasppob";
import {
  NataGameAppIcon,
  NataItemCurrencyIcon,
  resolvePpobBrandIcon,
} from "./nata-game-artwork";
import { NataNativeDialog, NataShell, useNataShell } from "./nata-shell";

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `nata_${crypto.randomUUID().replace(/-/g, "").slice(0, 28)}`;
  }
  return `nata_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function availabilityLabel(sku: NataPublicSku): string | null {
  if (sku.availability === "ready") return null;
  if (sku.availability === "cutoff") {
    return sku.start_cut_off && sku.end_cut_off
      ? `Cut-off ${sku.start_cut_off}-${sku.end_cut_off} WIB`
      : "Jam cut-off";
  }
  if (sku.availability === "low_deposit") return "Stok disesuaikan";
  return "Sementara kosong";
}

export function NataTopupView({ slug, initialSku }: { slug: string; initialSku?: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["nata-game-detail", slug],
    queryFn: () => getNataGameDetail({ data: { slug } }),
    staleTime: 25_000,
  });

  return (
    <NataShell brand={data?.brand}>
      <NataTopupCheckoutBody
        initialSku={initialSku}
        data={data}
        isLoading={isLoading}
      />
    </NataShell>
  );
}

function NataTopupCheckoutBody({
  initialSku,
  data,
  isLoading,
}: {
  initialSku?: string;
  data: Awaited<ReturnType<typeof getNataGameDetail>> | undefined;
  isLoading: boolean;
}) {
  const qc = useQueryClient();
  const { member, openMemberModal } = useNataShell();

  const [userId, setUserId] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<NataPaymentMethod>("qris");
  const [selectedSkuCode, setSelectedSkuCode] = useState<string | null>(initialSku ?? null);
  const [voucherInput, setVoucherInput] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    title: string;
    discountIdr: number;
  } | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [checkingVoucher, setCheckingVoucher] = useState(false);

  const [plnInfo, setPlnInfo] = useState<{ name: string; power: string } | null>(null);
  const [plnError, setPlnError] = useState<string | null>(null);
  const [checkingPln, setCheckingPln] = useState(false);

  const [guideOpen, setGuideOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey());
  const [activeSubGroup, setActiveSubGroup] = useState<string>("all");

  // Auto-isi kontak WhatsApp & Email dari profil Member saat login agar order pakai saldo instan
  useEffect(() => {
    if (!member) return;
    setWhatsapp((prev) => (prev.trim() ? prev : member.whatsapp));
    if (member.email) {
      setEmail((prev) => (prev.trim() ? prev : member.email ?? ""));
    }
  }, [member]);

  const game = data?.found ? data.game : null;
  const allSkus = data?.found ? data.skus : [];

  // Sinkronkan pre-seleksi SKU dari query `?sku=...` (misalnya klik dari TOP UP KILAT / Promo Fest)
  useEffect(() => {
    if (!initialSku || allSkus.length === 0) return;
    const target = allSkus.find((s) => s.buyer_sku_code === initialSku && s.availability === "ready");
    if (target) {
      setSelectedSkuCode(target.buyer_sku_code);
    }
  }, [initialSku, allSkus]);

  // Deteksi operator otomatis untuk kategori Pulsa & Paket Data
  const detectedCarrier = useMemo(() => {
    if (!game || (game.category !== "pulsa" && game.category !== "data")) return null;
    return detectIndonesianCarrier(userId);
  }, [game, userId]);

  const carrierFilteredSkus = useMemo(() => {
    if (!detectedCarrier) return allSkus;
    const matched = allSkus.filter((s) => matchesDetectedCarrier(s.brand, detectedCarrier));
    return matched.length > 0 ? matched : allSkus;
  }, [allSkus, detectedCarrier]);

  const subGroups = useMemo(() => {
    const groups = new Map<string, NataPublicSku[]>();
    for (const sku of carrierFilteredSkus) {
      const key = sku.sub_group || "Pilihan Produk";
      const list = groups.get(key) ?? [];
      list.push(sku);
      groups.set(key, list);
    }
    return Array.from(groups.entries());
  }, [carrierFilteredSkus]);

  const visibleGroups = useMemo(() => {
    if (activeSubGroup === "all") return subGroups;
    return subGroups.filter(([key]) => key === activeSubGroup);
  }, [subGroups, activeSubGroup]);

  const selectedSku = useMemo(
    () => allSkus.find((s) => s.buyer_sku_code === selectedSkuCode) ?? null,
    [allSkus, selectedSkuCode],
  );

  const effectivePrice = selectedSku
    ? selectedSku.flash_sale
      ? selectedSku.flash_sale.promo_price_idr
      : selectedSku.selling_price_idr
    : 0;
  const discountIdr = appliedVoucher ? Math.min(appliedVoucher.discountIdr, Math.max(0, effectivePrice - 1000)) : 0;
  const afterDiscount = Math.max(0, effectivePrice - discountIdr);
  const isBalanceMethod = paymentMethod === "balance";
  const memberBalanceIdr = member?.balanceIdr ?? 0;
  const balanceSufficient = Boolean(member && selectedSku && memberBalanceIdr >= afterDiscount);
  const balanceShortfall = selectedSku ? Math.max(0, afterDiscount - memberBalanceIdr) : 0;
  const adminFeeIdr =
    !isBalanceMethod && data?.found && selectedSku
      ? (data.qrisAdminFeeFlat || 0) +
        (data.qrisAdminFeePercent > 0 ? Math.ceil((afterDiscount * data.qrisAdminFeePercent) / 100) : 0)
      : 0;
  const estimatedTotal = afterDiscount + adminFeeIdr;
  const canSubmitOrder = Boolean(
    !submitting &&
      selectedSku &&
      data?.found &&
      !data.depositBlocked &&
      (isBalanceMethod ? balanceSufficient : data.qrisReady),
  );

  const handleCheckPln = async () => {
    const clean = userId.replace(/[^0-9]/g, "");
    if (!/^[0-9]{11,13}$/.test(clean)) {
      setPlnError("Nomor meter / ID pelanggan PLN harus 11 sampai 13 digit angka.");
      return;
    }
    setCheckingPln(true);
    setPlnError(null);
    setPlnInfo(null);
    try {
      const res = await inquireNataPlnTarget({ data: { customerNo: clean } });
      if (res.ok) {
        setPlnInfo({ name: res.name, power: res.segmentPower });
      } else {
        setPlnError(res.error);
      }
    } catch {
      setPlnError("Gagal memeriksa ID Pelanggan PLN saat ini.");
    } finally {
      setCheckingPln(false);
    }
  };

  const handleApplyVoucher = async () => {
    const code = voucherInput.trim().toUpperCase();
    if (code.length < 3) {
      setVoucherError("Masukkan kode voucher minimal 3 karakter.");
      return;
    }
    if (!selectedSku || !game) {
      setVoucherError("Pilih nominal terlebih dahulu sebelum menerapkan voucher.");
      return;
    }
    setCheckingVoucher(true);
    setVoucherError(null);
    try {
      const res = await previewNataVoucher({
        data: { code, gameSlug: game.slug, amountIdr: effectivePrice },
      });
      if (res.ok) {
        setAppliedVoucher({ code: res.code, title: res.title, discountIdr: res.discountIdr });
      } else {
        setAppliedVoucher(null);
        setVoucherError(res.error);
      }
    } catch {
      setVoucherError("Gagal memeriksa voucher.");
    } finally {
      setCheckingVoucher(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!game || !selectedSku) {
      setSubmitError("Pilih nominal produk terlebih dahulu.");
      return;
    }
    const targetCheck = combineGameTarget(game.input_mode, userId, zoneId);
    if (!targetCheck.ok) {
      setSubmitError(targetCheck.error);
      return;
    }
    if (!isValidIndonesianWhatsapp(whatsapp)) {
      setSubmitError("Masukkan nomor WhatsApp aktif Indonesia diawali 08 (10-14 digit).");
      return;
    }

    if (isBalanceMethod) {
      if (!member) {
        setSubmitError("Silakan masuk akun member untuk membayar langsung menggunakan Saldo.");
        openMemberModal();
        return;
      }
      if (memberBalanceIdr < afterDiscount) {
        setSubmitError(
          `Saldo Anda ${formatIdr(memberBalanceIdr)} belum mencukupi total ${formatIdr(afterDiscount)}. Isi saldo terlebih dahulu atau pilih bayar QRIS.`,
        );
        return;
      }
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await createNataGuestOrder({
        data: {
          gameSlug: game.slug,
          buyerSkuCode: selectedSku.buyer_sku_code,
          userId: targetCheck.userId,
          zoneId: targetCheck.zoneId,
          nickname: plnInfo?.name ?? "",
          whatsapp: whatsapp.trim(),
          email: email.trim(),
          voucherCode: appliedVoucher?.code ?? "",
          paymentMethod,
          idempotencyKey,
        },
      });

      if (!res.ok) {
        setSubmitError(res.error);
        setIdempotencyKey(createIdempotencyKey());
        return;
      }

      if (isBalanceMethod) {
        void qc.invalidateQueries({ queryKey: ["nata-member-state"] });
        void qc.invalidateQueries({ queryKey: ["nata-member-wallet"] });
      }

      saveLocalNataOrder({
        invoiceNumber: res.invoiceNumber,
        guestToken: res.guestToken,
        gameName: game.name,
        productName: selectedSku.display_name,
        payableAmount: res.order.payable_amount_idr,
        createdAt: res.order.created_at,
      });

      const targetUrl = `${resolveNataHref(`/invoice/${res.invoiceNumber}`)}?t=${encodeURIComponent(res.guestToken)}`;
      window.location.assign(targetUrl);
    } catch {
      setSubmitError("Terjadi gangguan koneksi saat membuat pesanan. Coba lagi.");
      setIdempotencyKey(createIdempotencyKey());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="mx-auto max-w-6xl px-4 py-6 pb-28 lg:pb-12">
        <a
          href={resolveNataHref("/")}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke Katalog
        </a>

        {isLoading ? (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="nata-card h-80 animate-pulse lg:col-span-8" />
            <div className="nata-card h-64 animate-pulse lg:col-span-4" />
          </div>
        ) : !data?.found || !game ? (
          <div className="nata-card mt-6 p-8 text-center">
            <h1 className="text-xl font-bold text-[var(--nata-text)]">Produk Tidak Ditemukan</h1>
            <p className="mt-2 text-sm text-[var(--nata-muted)]">
              Game atau layanan yang Anda buka tidak tersedia atau sedang dinonaktifkan.
            </p>
            <a href={resolveNataHref("/")} className="nata-btn-primary mt-5">
              Lihat Semua Game
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder} noValidate className="mt-4 grid gap-6 lg:grid-cols-12">
            {/* Kolom Kiri: Info Game + 3 Langkah Order */}
            <div className="space-y-5 lg:col-span-8">
              {/* Header Identitas Game */}
              <div className="nata-card overflow-hidden">
                <div className="flex flex-col gap-4 bg-[var(--nata-surface)] p-5 sm:flex-row sm:items-center">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-[var(--nata-border-strong)]">
                    <NataGameAppIcon
                      slug={game.slug}
                      name={game.name}
                      category={game.category}
                      coverUrl={game.cover_url}
                      accentHex={game.accent_hex}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <h1 className="text-xl font-extrabold text-[var(--nata-text)] sm:text-2xl">
                      {game.name}
                    </h1>
                    {game.publisher ? (
                      <p className="text-xs font-semibold text-[var(--nata-muted)]">{game.publisher}</p>
                    ) : null}
                    {game.description ? (
                      <p className="mt-1.5 text-sm text-[var(--nata-muted)]">{game.description}</p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[var(--nata-muted)]">
                      <span className="inline-flex items-center gap-1 text-[var(--nata-emerald)] font-semibold">
                        <Zap className="h-3.5 w-3.5" />
                        Otomatis 24 Jam
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-[var(--nata-accent)]" />
                        Tanpa Login / Daftar
                      </span>
                      {game.id_guide ? (
                        <button
                          type="button"
                          onClick={() => setGuideOpen(true)}
                          className="inline-flex items-center gap-1 font-semibold text-[var(--nata-accent)] hover:underline"
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                          Cara Cek ID
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              {/* LANGKAH 1: Data Akun / Nomor Tujuan */}
              <section className="nata-card p-5">
                <div className="flex items-center gap-2.5 border-b border-[var(--nata-border)] pb-3.5">
                  <span className="nata-mono flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-accent)] text-xs font-extrabold text-[var(--nata-accent-ink)]">
                    1
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-[var(--nata-text)]">
                      Masukkan Data Tujuan
                    </h2>
                    <p className="text-xs text-[var(--nata-muted)]">
                      Pastikan ID atau nomor sudah benar agar item terkirim ke akun Anda.
                    </p>
                  </div>
                </div>

                <div
                  className={`mt-4 grid gap-4 ${
                    game.input_mode === "user_id_and_zone" || game.input_mode === "user_id_and_server"
                      ? "sm:grid-cols-2"
                      : "grid-cols-1"
                  }`}
                >
                  <div>
                    <label htmlFor="nata-target-uid" className="block text-xs font-bold text-[var(--nata-text)]">
                      {game.user_id_label}
                    </label>
                    {game.id_guide ? (
                      <p id="nata-uid-hint" className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
                        {game.id_guide.slice(0, 120)}
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      <input
                        id="nata-target-uid"
                        type={game.input_mode === "phone_number" ? "tel" : "text"}
                        inputMode={
                          game.input_mode === "phone_number" || game.input_mode === "pln_meter"
                            ? "numeric"
                            : "text"
                        }
                        autoComplete={game.input_mode === "phone_number" ? "tel-national" : "off"}
                        required
                        minLength={3}
                        value={userId}
                        onChange={(e) => {
                          setUserId(e.target.value);
                          setPlnInfo(null);
                          setPlnError(null);
                        }}
                        placeholder={game.user_id_placeholder || "Masukkan ID tujuan"}
                        aria-describedby={game.id_guide ? "nata-uid-hint" : undefined}
                        className="nata-input nata-mono"
                      />
                      {game.input_mode === "pln_meter" ? (
                        <button
                          type="button"
                          onClick={handleCheckPln}
                          disabled={checkingPln}
                          className="nata-btn-secondary shrink-0"
                        >
                          {checkingPln ? <Loader2 className="h-4 w-4 animate-spin" /> : "Cek ID"}
                        </button>
                      ) : null}
                    </div>
                    <p className="nata-field-error">Isi {game.user_id_label} dengan benar.</p>

                    {detectedCarrier ? (
                      <p className="mt-2 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                        {resolvePpobBrandIcon(detectedCarrier.label) ? (
                          <img
                            src={resolvePpobBrandIcon(detectedCarrier.label) ?? ""}
                            alt={detectedCarrier.label}
                            width={18}
                            height={18}
                            className="h-4 w-4 rounded object-cover"
                          />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Operator terdeteksi: {detectedCarrier.label}
                      </p>
                    ) : null}

                    {plnInfo ? (
                      <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                        Pelanggan PLN: <strong>{plnInfo.name}</strong>
                        {plnInfo.power ? ` · Daya ${plnInfo.power}` : ""}
                      </div>
                    ) : null}
                    {plnError ? (
                      <p className="mt-2 text-xs text-amber-300">{plnError}</p>
                    ) : null}
                  </div>

                  {game.input_mode === "user_id_and_zone" ? (
                    <div>
                      <label htmlFor="nata-target-zone" className="block text-xs font-bold text-[var(--nata-text)]">
                        {game.zone_id_label || "Zone ID"}
                      </label>
                      <p className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
                        Angka di dalam tanda kurung setelah User ID.
                      </p>
                      <input
                        id="nata-target-zone"
                        type="text"
                        inputMode="numeric"
                        required
                        minLength={2}
                        maxLength={12}
                        value={zoneId}
                        onChange={(e) => setZoneId(e.target.value)}
                        placeholder={game.zone_id_placeholder || "Contoh: 1234"}
                        className="nata-input nata-mono"
                      />
                      <p className="nata-field-error">Zone ID wajib diisi (2-12 karakter).</p>
                    </div>
                  ) : null}

                  {game.input_mode === "user_id_and_server" ? (
                    <div>
                      <label htmlFor="nata-target-server" className="block text-xs font-bold text-[var(--nata-text)]">
                        {game.zone_id_label || "Pilih Server"}
                      </label>
                      <p className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
                        Sesuaikan dengan server akun game Anda.
                      </p>
                      <select
                        id="nata-target-server"
                        required
                        value={zoneId}
                        onChange={(e) => setZoneId(e.target.value)}
                        className="nata-input"
                      >
                        <option value="">-- Pilih Server --</option>
                        {game.server_options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>
              </section>

              {/* LANGKAH 2: Pilih Nominal */}
              <section className="nata-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nata-border)] pb-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="nata-mono flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-accent)] text-xs font-extrabold text-[var(--nata-accent-ink)]">
                      2
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-[var(--nata-text)]">Pilih Nominal</h2>
                      <p className="text-xs text-[var(--nata-muted)]">
                        {carrierFilteredSkus.length} paket tersedia · Harga final transparan
                      </p>
                    </div>
                  </div>

                  {subGroups.length > 1 ? (
                    <div className="flex gap-1.5 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => setActiveSubGroup("all")}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                          activeSubGroup === "all"
                            ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                            : "border border-[var(--nata-border)] text-[var(--nata-muted)]"
                        }`}
                      >
                        Semua
                      </button>
                      {subGroups.map(([grp]) => (
                        <button
                          key={grp}
                          type="button"
                          onClick={() => setActiveSubGroup(grp)}
                          className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-semibold ${
                            activeSubGroup === grp
                              ? "bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                              : "border border-[var(--nata-border)] text-[var(--nata-muted)]"
                          }`}
                        >
                          {grp}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {carrierFilteredSkus.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-[var(--nata-border)] bg-[var(--nata-bg)] p-6 text-center text-sm text-[var(--nata-muted)]">
                    Belum ada SKU Digiflazz yang terhubung ke {game.name}. Admin dapat menyinkronkan katalog di Dashboard NataGamestore.
                  </div>
                ) : (
                  <div className="mt-4 space-y-5">
                    {visibleGroups.map(([groupTitle, skus]) => (
                      <div key={groupTitle}>
                        <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[var(--nata-muted)]">
                          {groupTitle}
                        </h3>
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                          {skus.map((sku) => {
                            const selected = selectedSkuCode === sku.buyer_sku_code;
                            const unavail = availabilityLabel(sku);
                            const disabled = sku.availability !== "ready";
                            const displayPrice = sku.flash_sale
                              ? sku.flash_sale.promo_price_idr
                              : sku.selling_price_idr;
                            const strikePrice = sku.flash_sale
                              ? sku.flash_sale.original_price_idr
                              : sku.strike_price_idr;

                            return (
                              <button
                                key={sku.buyer_sku_code}
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                  setSelectedSkuCode(sku.buyer_sku_code);
                                  setAppliedVoucher(null);
                                  setVoucherError(null);
                                  setSubmitError(null);
                                }}
                                aria-pressed={selected}
                                className={`relative flex flex-col justify-between rounded-xl p-3.5 text-left transition-all ${
                                  selected
                                    ? "nata-card-selected"
                                    : disabled
                                      ? "border border-[var(--nata-border)] bg-[var(--nata-bg)]/60 opacity-55 cursor-not-allowed"
                                      : "nata-card-interactive"
                                }`}
                              >
                                <div>
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <NataItemCurrencyIcon
                                        gameSlug={game.slug}
                                        skuName={sku.display_name}
                                        brand={sku.brand}
                                        alt={sku.display_name}
                                        size={26}
                                      />
                                      <span className="text-xs font-bold leading-snug text-[var(--nata-text)] sm:text-[13px]">
                                        {sku.display_name}
                                      </span>
                                    </div>
                                    {selected ? (
                                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]">
                                        <Check className="h-3 w-3" />
                                      </span>
                                    ) : null}
                                  </div>

                                  {sku.flash_sale ? (
                                    <span className="mt-1.5 inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                                      Flash Sale · Sisa {sku.flash_sale.remaining}
                                    </span>
                                  ) : sku.badge_text ? (
                                    <span className="mt-1.5 inline-block rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                                      {sku.badge_text}
                                    </span>
                                  ) : null}
                                </div>

                                <div className="mt-3 pt-2 border-t border-[var(--nata-border)]/70">
                                  {unavail ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                                      <Clock className="h-3 w-3" />
                                      {unavail}
                                    </span>
                                  ) : (
                                    <div className="flex flex-wrap items-baseline gap-1.5">
                                      <span
                                        className={`nata-num text-sm font-extrabold ${
                                          sku.flash_sale ? "text-[var(--nata-gold)]" : "text-[var(--nata-accent)]"
                                        }`}
                                      >
                                        {formatIdr(displayPrice)}
                                      </span>
                                      {strikePrice && strikePrice > displayPrice ? (
                                        <span className="nata-num text-[11px] text-[var(--nata-subtle)] line-through">
                                          {formatIdr(strikePrice)}
                                        </span>
                                      ) : null}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* LANGKAH 3: Pilih Metode Pembayaran (Saldo Member vs QRIS Tanpa Login), Voucher & Kontak */}
              <section className="nata-card p-5 space-y-5">
                <div className="flex items-center gap-2.5 border-b border-[var(--nata-border)] pb-3.5">
                  <span className="nata-mono flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-accent)] text-xs font-extrabold text-[var(--nata-accent-ink)]">
                    3
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-[var(--nata-text)]">
                      Metode Pembayaran & Kontak
                    </h2>
                    <p className="text-xs text-[var(--nata-muted)]">
                      Bayar langsung pakai Saldo Member (instan 0% admin) atau QRIS tanpa perlu login.
                    </p>
                  </div>
                </div>

                {/* Pilihan Metode Bayar: Choice Radio Cards (<label> + direct radio child, :has(:checked), zero nested interactive) */}
                <div role="radiogroup" aria-label="Pilih metode pembayaran" className="grid gap-3">
                  {/* Opsi 1: Saldo Member NataGamestore */}
                  <div className="space-y-2">
                    <label
                      className="block cursor-pointer rounded-xl border-2 border-[var(--nata-border)] bg-[var(--nata-surface)] p-4 transition-colors hover:border-[var(--nata-border-strong)] has-[:checked]:border-[var(--nata-accent)] has-[:checked]:bg-[var(--nata-surface-2)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--nata-accent)]"
                    >
                      <input
                        type="radio"
                        name="nata_payment_method"
                        value="balance"
                        checked={isBalanceMethod}
                        onChange={() => {
                          setPaymentMethod("balance");
                          setSubmitError(null);
                        }}
                        className="sr-only"
                      />
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-[var(--nata-gold-text)]">
                            <Wallet className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[var(--nata-text)]">
                                Saldo Member NataGamestore
                              </span>
                              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-bold text-emerald-400">
                                Instan · 0% Admin
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                              {member ? (
                                <>
                                  Saldo Anda:{" "}
                                  <strong className="nata-num text-[var(--nata-text)]">
                                    {formatIdr(memberBalanceIdr)}
                                  </strong>
                                  {selectedSku && !balanceSufficient ? (
                                    <span className="text-amber-400">
                                      {" "}
                                      · Kurang {formatIdr(balanceShortfall)}
                                    </span>
                                  ) : (
                                    " · Auto-refund penuh ke saldo jika gagal"
                                  )}
                                </>
                              ) : (
                                "Masuk akun member untuk order 1-klik tanpa scan QRIS tiap transaksi."
                              )}
                            </p>
                          </div>
                        </div>

                        <span
                          aria-hidden="true"
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                            isBalanceMethod
                              ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                              : "border-[var(--nata-border-strong)]"
                          }`}
                        >
                          {isBalanceMethod ? <Check className="h-3 w-3" /> : null}
                        </span>
                      </div>
                    </label>

                    {!member ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)]/70 px-3.5 py-2 text-xs">
                        <span className="text-[var(--nata-muted)]">
                          Belum login? Masuk atau daftar gratis untuk pakai saldo member.
                        </span>
                        <button
                          type="button"
                          onClick={() => openMemberModal()}
                          className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
                        >
                          Masuk / Daftar
                        </button>
                      </div>
                    ) : selectedSku && !balanceSufficient ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs">
                        <span className="text-amber-300">
                          Saldo kurang <strong className="nata-num">{formatIdr(balanceShortfall)}</strong> untuk item ini.
                        </span>
                        <button
                          type="button"
                          onClick={() => openMemberModal()}
                          className="nata-btn-primary !py-1.5 !px-3 !text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Isi Saldo QRIS
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {/* Opsi 2: QRIS NataGamestore (Tanpa Login / Guest) */}
                  <label
                    className="block cursor-pointer rounded-xl border-2 border-[var(--nata-border)] bg-[var(--nata-surface)] p-4 transition-colors hover:border-[var(--nata-border-strong)] has-[:checked]:border-[var(--nata-accent)] has-[:checked]:bg-[var(--nata-surface-2)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--nata-accent)]"
                  >
                    <input
                      type="radio"
                      name="nata_payment_method"
                      value="qris"
                      checked={!isBalanceMethod}
                      onChange={() => {
                        setPaymentMethod("qris");
                        setSubmitError(null);
                      }}
                      className="sr-only"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--nata-accent)]/15 text-[var(--nata-accent)]">
                          <QrCode className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[var(--nata-text)]">
                              {data.qrisMerchantLabel} (Tanpa Login)
                            </span>
                            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-bold text-emerald-400">
                              {data.qrisReady ? "Aktif" : "Belum Aktif"}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--nata-muted)]">
                            DANA, GoPay, OVO, ShopeePay, M-Banking · Verifikasi otomatis 8 detik
                          </p>
                        </div>
                      </div>
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          !isBalanceMethod
                            ? "border-[var(--nata-accent)] bg-[var(--nata-accent)] text-[var(--nata-accent-ink)]"
                            : "border-[var(--nata-border-strong)]"
                        }`}
                      >
                        {!isBalanceMethod ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </div>
                  </label>
                </div>

                {/* Kode Promo / Voucher */}
                <div>
                  <label htmlFor="nata-voucher" className="block text-xs font-bold text-[var(--nata-text)]">
                    Kode Voucher Promo (Opsional)
                  </label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      id="nata-voucher"
                      type="text"
                      value={voucherInput}
                      onChange={(e) => {
                        setVoucherInput(e.target.value.toUpperCase());
                        setVoucherError(null);
                      }}
                      placeholder="Masukkan kode voucher"
                      className="nata-input nata-mono uppercase"
                    />
                    <button
                      type="button"
                      onClick={handleApplyVoucher}
                      disabled={checkingVoucher || !voucherInput.trim()}
                      className="nata-btn-secondary shrink-0"
                    >
                      {checkingVoucher ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
                      Pakai
                    </button>
                  </div>
                  {appliedVoucher ? (
                    <p className="mt-1.5 text-xs font-semibold text-emerald-300">
                      Voucher {appliedVoucher.code} aktif: hemat {formatIdr(appliedVoucher.discountIdr)}
                    </p>
                  ) : null}
                  {voucherError ? <p className="mt-1.5 text-xs text-rose-300">{voucherError}</p> : null}
                </div>

                {/* WhatsApp & Email Opsional */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="nata-wa" className="block text-xs font-bold text-[var(--nata-text)]">
                      Nomor WhatsApp Aktif *
                    </label>
                    <p id="nata-wa-hint" className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
                      Format Indonesia 08xxxxxxxxxx (untuk lacak pesanan).
                    </p>
                    <input
                      id="nata-wa"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      required
                      pattern="(08|628)[0-9]{8,12}"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="081234567890"
                      aria-describedby="nata-wa-hint"
                      className="nata-input nata-mono"
                    />
                    <p className="nata-field-error">
                      Masukkan nomor WhatsApp valid diawali 08 (10-14 digit).
                    </p>
                  </div>

                  <div>
                    <label htmlFor="nata-email" className="block text-xs font-bold text-[var(--nata-text)]">
                      Email Struk (Opsional)
                    </label>
                    <p id="nata-email-hint" className="mt-0.5 mb-1.5 text-[11px] text-[var(--nata-muted)]">
                      Opsional untuk arsip pembelian Anda.
                    </p>
                    <input
                      id="nata-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nama@email.com"
                      aria-describedby="nata-email-hint"
                      className="nata-input"
                    />
                    <p className="nata-field-error">Format email tidak valid.</p>
                  </div>
                </div>
              </section>
            </div>

            {/* Kolom Kanan: Ringkasan Pesanan Sticky */}
            <aside className="lg:col-span-4">
              <div className="nata-card sticky top-20 p-5 space-y-4">
                <h2 className="text-base font-bold text-[var(--nata-text)]">Ringkasan Pesanan</h2>

                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--nata-muted)]">Produk</span>
                    <span className="font-semibold text-[var(--nata-text)] text-right">
                      {game.name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--nata-muted)]">Item</span>
                    <span className="font-semibold text-[var(--nata-text)] text-right">
                      {selectedSku ? selectedSku.display_name : "Belum dipilih"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--nata-muted)]">Tujuan</span>
                    <span className="nata-mono text-xs font-semibold text-[var(--nata-text)] text-right">
                      {userId.trim()
                        ? zoneId.trim()
                          ? `${userId.trim()} (${zoneId.trim()})`
                          : userId.trim()
                        : "Belum diisi"}
                    </span>
                  </div>

                  <div className="border-t border-[var(--nata-border)] pt-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--nata-muted)]">Harga Item</span>
                      <span className="nata-num text-[var(--nata-text)]">
                        {selectedSku ? formatIdr(effectivePrice) : "-"}
                      </span>
                    </div>
                    {discountIdr > 0 ? (
                      <div className="flex items-center justify-between text-xs text-emerald-300">
                        <span>Diskon ({appliedVoucher?.code})</span>
                        <span className="nata-num">-{formatIdr(discountIdr)}</span>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--nata-muted)]">Metode Bayar</span>
                      <span className="font-semibold text-[var(--nata-text)]">
                        {isBalanceMethod ? "Saldo Member" : "QRIS Otomatis"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--nata-muted)]">
                        {isBalanceMethod ? "Biaya Admin Saldo" : "Biaya Admin QRIS"}
                      </span>
                      <span className="nata-num text-emerald-400">
                        {adminFeeIdr === 0 ? "Gratis (Rp0)" : formatIdr(adminFeeIdr)}
                      </span>
                    </div>
                    {isBalanceMethod && member && selectedSku ? (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--nata-muted)]">Sisa Saldo Setelah Bayar</span>
                        <span
                          className={`nata-num font-bold ${
                            balanceSufficient ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {balanceSufficient
                            ? formatIdr(memberBalanceIdr - estimatedTotal)
                            : `Kurang ${formatIdr(balanceShortfall)}`}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-baseline justify-between border-t border-[var(--nata-border)] pt-3">
                    <span className="text-sm font-bold text-[var(--nata-text)]">Total Bayar</span>
                    <span className="nata-num text-xl font-extrabold text-[var(--nata-accent)]">
                      {selectedSku ? formatIdr(estimatedTotal) : "Rp0"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--nata-subtle)]">
                    {isBalanceMethod
                      ? "Tanpa kode unik. Saldo terpotong pas dan pesanan langsung dikirim ke server game dalam hitungan detik."
                      : "Sistem akan menambahkan kode unik 3 digit (+Rp1-999) pada QRIS agar pembayaran terkonfirmasi otomatis tanpa perlu kirim bukti."}
                  </p>
                </div>

                {submitError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={!canSubmitOrder}
                  className="nata-btn-primary w-full py-3"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {isBalanceMethod ? "Memproses Pembayaran Saldo..." : "Membuat QRIS Pembayaran..."}
                    </>
                  ) : isBalanceMethod ? (
                    <>
                      <Wallet className="h-4 w-4" />
                      Bayar Langsung Pakai Saldo
                    </>
                  ) : (
                    <>
                      <QrCode className="h-4 w-4" />
                      Bayar Sekarang (Tanpa Login)
                    </>
                  )}
                </button>
              </div>
            </aside>

            {/* Mobile Sticky Bottom Checkout Bar */}
            <div className="nata-no-print fixed inset-x-0 bottom-0 z-30 border-t border-[var(--nata-border)] bg-[var(--nata-topbar)] px-4 py-3 backdrop-blur-md lg:hidden">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-[11px] text-[var(--nata-muted)]">
                    {selectedSku ? selectedSku.display_name : "Pilih nominal dulu"}
                  </div>
                  <div className="nata-num text-base font-extrabold text-[var(--nata-accent)]">
                    {selectedSku ? formatIdr(estimatedTotal) : "Rp0"}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!canSubmitOrder}
                  className="nata-btn-primary shrink-0 px-5"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : isBalanceMethod ? (
                    "Bayar Saldo"
                  ) : (
                    "Bayar QRIS"
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      <NataNativeDialog
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={`Cara Menemukan ${game?.user_id_label ?? "User ID"}`}
      >
        <p>{game?.id_guide}</p>
      </NataNativeDialog>
    </>
  );
}
