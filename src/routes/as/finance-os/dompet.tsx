import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PiggyBank,
  Plus,
  QrCode,
  RefreshCw,
  Scale,
  Wallet,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

import { QrisFrameStatusOverlay, useQrisPaidSequence } from "@/components/ebry/qris-payment-transition";
import { useOwnerFinance } from "@/components/finance-os/finance-os-context";
import {
  checkOwnerSavingDepositStatus,
  createOwnerSavingDeposit,
  markOwnerDepositCleared,
  reconcileOwnerAccount,
  syncWatchOnlyWallet,
  upsertOwnerAccount,
  upsertOwnerPocket,
} from "@/lib/owner-finance.functions";
import { estimateQrisSavingMdr } from "@/lib/owner-finance-math";
import type { SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";

export const Route = createFileRoute("/as/finance-os/dompet")({
  component: OwnerFinanceWalletsAndPocketsPage,
});

function OwnerFinanceWalletsAndPocketsPage() {
  const { data, fmtIdr, refresh } = useOwnerFinance();
  const activeAccounts = data.accounts.filter((a) => !a.is_archived);
  const activePockets = data.pockets.filter((p) => !p.is_archived);

  // Add Account state
  const [accName, setAccName] = useState("");
  const [accInst, setAccInst] = useState("");
  const [accType, setAccType] = useState<
    "bank" | "ewallet" | "cash" | "rdn" | "credit_card" | "crypto_watch" | "business_op"
  >("bank");
  const [accBal, setAccBal] = useState("0");
  const [accWalletAddr, setAccWalletAddr] = useState("");
  const [accChain, setAccChain] = useState<SupportedWeb3Chain>("solana");
  const [savingAcc, setSavingAcc] = useState(false);

  // Reconcile state
  const [reconcileId, setReconcileId] = useState<string | null>(null);
  const [reconcileActual, setReconcileActual] = useState("");
  const [reconciling, setReconciling] = useState(false);

  // Add Pocket state
  const [pName, setPName] = useState("");
  const [pTarget, setPTarget] = useState("10000000");
  const [pCurrent, setPCurrent] = useState("0");
  const [pEmergency, setPEmergency] = useState(false);
  const [pDegen, setPDegen] = useState(false);
  const [savingPocket, setSavingPocket] = useState(false);

  // 3-Jalur Saving Deposit state
  const [depMode, setDepMode] = useState<"direct_zero_fee" | "qris_pg" | "profit_sweep">("direct_zero_fee");
  const [depAmount, setDepAmount] = useState("250000");
  const [depAccountId, setDepAccountId] = useState(activeAccounts[0]?.id ?? "");
  const [depPocketId, setDepPocketId] = useState(activePockets[0]?.id ?? "");
  const [depProvider, setDepProvider] = useState<"sennpayy" | "digitalpedia">("sennpayy");
  const [depNote, setDepNote] = useState("");
  const [creatingDep, setCreatingDep] = useState(false);
  const [activeQris, setActiveQris] = useState<{
    depositId: string;
    depositNumber: string;
    provider: string;
    amountIdr: number;
    qrImageUrl: string;
    payUrl: string;
    advisoryMessage: string;
  } | null>(null);
  const [qrisPaid, setQrisPaid] = useState(false);

  const qrisSeq = useQrisPaidSequence({
    onComplete: async () => {
      await refresh();
    },
  });

  const upsertAccFn = useServerFn(upsertOwnerAccount);
  const reconcileFn = useServerFn(reconcileOwnerAccount);
  const upsertPocketFn = useServerFn(upsertOwnerPocket);
  const createDepFn = useServerFn(createOwnerSavingDeposit);
  const checkDepFn = useServerFn(checkOwnerSavingDepositStatus);
  const clearDepFn = useServerFn(markOwnerDepositCleared);
  const syncWalletFn = useServerFn(syncWatchOnlyWallet);

  const depNumeric = Number(depAmount.replace(/[^\d]/g, "")) || 0;
  const mdrPreview = estimateQrisSavingMdr(depNumeric);

  // Auto-poll QRIS saving deposit status + visibility resume check
  useEffect(() => {
    if (!activeQris || qrisPaid) return;
    let alive = true;
    const checkNow = async () => {
      try {
        const res = await checkDepFn({ data: { depositId: activeQris.depositId } });
        if (alive && res.ok && res.status === "paid") {
          setQrisPaid(true);
          qrisSeq.trigger();
          toast.success("Setoran tabungan QRIS terdeteksi lunas.");
        }
      } catch {
        /* ignore transient poll error */
      }
    };
    const interval = window.setInterval(checkNow, 4_500);
    const onVis = () => {
      if (document.visibilityState === "visible") void checkNow();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [activeQris, qrisPaid, checkDepFn, refresh]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accName.trim()) return;
    setSavingAcc(true);
    try {
      const res = await upsertAccFn({
        data: {
          name: accName.trim(),
          safeAlias: accName.trim(),
          institution: accInst.trim(),
          accountType: accType,
          currency: accType === "crypto_watch" ? "SOL" : "IDR",
          balanceIdr: Number(accBal.replace(/[^\d-]/g, "")) || 0,
          publicWalletAddress: accType === "crypto_watch" ? accWalletAddr.trim() || null : null,
          walletChain: accType === "crypto_watch" ? accChain : null,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Rekening / Dompet berhasil ditambahkan.");
      setAccName("");
      setAccInst("");
      setAccBal("0");
      setAccWalletAddr("");
      await refresh();
    } finally {
      setSavingAcc(false);
    }
  }

  async function handleReconcile(accountId: string) {
    const actual = Number(reconcileActual.replace(/[^\d-]/g, ""));
    if (!Number.isFinite(actual)) {
      toast.error("Masukkan saldo aktual yang valid.");
      return;
    }
    setReconciling(true);
    try {
      const res = await reconcileFn({ data: { accountId, actualBalanceIdr: actual } });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Saldo dicocokkan (selisih ${fmtIdr(Number(res.result?.deltaIdr ?? 0), { signed: true })}).`);
      setReconcileId(null);
      setReconcileActual("");
      await refresh();
    } finally {
      setReconciling(false);
    }
  }

  async function handleSyncWatchWallet(accId: string, chain: SupportedWeb3Chain, addr: string) {
    const res = await syncWalletFn({ data: { chain, publicAddress: addr } });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    const solUsd = data.settings.sol_to_usd || 165;
    const estIdr =
      res.symbol === "SOL"
        ? Math.round(res.nativeBalance * solUsd * data.settings.usd_to_idr)
        : Math.round(res.nativeBalance * 3000 * data.settings.usd_to_idr);
    await reconcileFn({
      data: {
        accountId: accId,
        actualBalanceIdr: estIdr,
        note: `Watch-only RPC sync: ${res.nativeBalance} ${res.symbol}`,
      },
    });
    toast.success(`Saldo watch-only tersinkron: ${res.nativeBalance} ${res.symbol} (±${fmtIdr(estIdr)})`);
    await refresh();
  }

  async function handleCreatePocket(e: React.FormEvent) {
    e.preventDefault();
    if (!pName.trim()) return;
    setSavingPocket(true);
    try {
      const res = await upsertPocketFn({
        data: {
          name: pName.trim(),
          category: pEmergency ? "dana_darurat" : pDegen ? "koin_micin" : "tabungan",
          targetIdr: Number(pTarget.replace(/[^\d]/g, "")) || 0,
          currentIdr: Number(pCurrent.replace(/[^\d]/g, "")) || 0,
          isEmergencyFund: pEmergency,
          isDegenBucket: pDegen,
          isLocked: pEmergency,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Kantong tabungan ditambahkan.");
      setPName("");
      setPCurrent("0");
      setPEmergency(false);
      setPDegen(false);
      await refresh();
    } finally {
      setSavingPocket(false);
    }
  }

  async function handleCreateSavingDeposit(e: React.FormEvent) {
    e.preventDefault();
    if (depNumeric < 10_000) {
      toast.error("Minimal setoran tabungan Rp10.000.");
      return;
    }
    setCreatingDep(true);
    setQrisPaid(false);
    try {
      const splits = depPocketId
        ? [
            {
              pocketId: depPocketId,
              pocketName: activePockets.find((p) => p.id === depPocketId)?.name ?? "",
              weightBps: 10000,
            },
          ]
        : activePockets.slice(0, 3).map((p, idx) => ({
            pocketId: p.id,
            pocketName: p.name,
            weightBps: idx === 0 ? 5000 : idx === 1 ? 3000 : 2000,
          }));

      const res = await createDepFn({
        data: {
          mode: depMode,
          amountIdr: depNumeric,
          targetAccountId: depAccountId || null,
          provider: depMode === "qris_pg" ? depProvider : undefined,
          splits,
          note: depNote.trim() || undefined,
        },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.qris) {
        setActiveQris(res.qris);
        toast.success(`QRIS Tabungan ${res.qris.depositNumber} dibuat.`);
      } else {
        setActiveQris(null);
        toast.success("Setoran tabungan berhasil tercatat dan dibagi otomatis ke kantong.");
        await refresh();
      }
      setDepNote("");
    } finally {
      setCreatingDep(false);
    }
  }

  async function handleMarkCleared(depositId: string) {
    const res = await clearDepFn({ data: { depositId } });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Settlement QRIS ditandai sudah dipindahkan ke rekening tabungan pribadi.");
    await refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Dompet, Kantong Tabungan & 3-Jalur Setor Otomatis</h1>
        <p className="text-xs text-[var(--fos-ink-muted)]">
          Kelola semua rekening nyata, cocokkan saldo asli 1 klik, dan setor tabungan via Transfer Rp0 MDR, Auto-Sweep Profit, atau QRIS PG opsional.
        </p>
      </div>

      {/* 3-Jalur Saving Deposit Panel */}
      <section className="fos-solid-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Setor Tabungan Terhitung Otomatis (3 Jalur)</h2>
            <p className="text-xs text-[var(--fos-ink-muted)]">
              Masuk ke schema privat owner_finance_private dan tidak pernah tercampur order atau saldo marketplace.
            </p>
          </div>
          <Badge label="Auto-Split Aktif" variant="info" />
        </div>

        <SegmentedControl
          label="Pilih jalur setoran tabungan"
          value={depMode}
          onChange={(v) => {
            setDepMode(v as typeof depMode);
            setActiveQris(null);
            setQrisPaid(false);
          }}
        >
          <SegmentedControlItem value="direct_zero_fee" label="Jalur 2: Transfer Rp0 MDR (Utama)" />
          <SegmentedControlItem value="profit_sweep" label="Jalur 3: Sweep Profit EBRYSTORE" />
          <SegmentedControlItem value="qris_pg" label="Jalur 1: QRIS PG Existing (Opsional)" />
        </SegmentedControl>

        {depMode === "qris_pg" && (
          <Banner
            status={mdrPreview.recommendZeroFeeAlternative ? "warning" : "info"}
            title={`Kalkulator MDR Transparan: Estimasi Potongan ${fmtIdr(mdrPreview.estimatedMdrIdr)} (${mdrPreview.ratePct}%)`}
            description={mdrPreview.advisoryMessage}
          />
        )}

        <form onSubmit={handleCreateSavingDeposit} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Nominal Setor (IDR)</label>
            <input
              type="number"
              min={10000}
              max={depMode === "qris_pg" ? 1000000 : 100000000}
              value={depAmount}
              onChange={(e) => setDepAmount(e.target.value)}
              className="fos-num w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Rekening Tujuan</label>
            <select
              value={depAccountId}
              onChange={(e) => setDepAccountId(e.target.value)}
              className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
            >
              <option value="">Tanpa rekening</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.safe_alias}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--fos-ink-muted)]">Kantong Target</label>
            <select
              value={depPocketId}
              onChange={(e) => setDepPocketId(e.target.value)}
              className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-sm"
            >
              <option value="">Auto-Split 3 Kantong Teratas (50/30/20)</option>
              {activePockets.map((p) => (
                <option key={p.id} value={p.id}>
                  100% ke {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            {depMode === "qris_pg" && (
              <select
                value={depProvider}
                onChange={(e) => setDepProvider(e.target.value as "sennpayy" | "digitalpedia")}
                aria-label="Provider QRIS"
                className="mr-2 rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-2.5 py-2 text-xs"
              >
                <option value="sennpayy">SennPayy</option>
                <option value="digitalpedia">DigitalPedia</option>
              </select>
            )}
            <Button
              label={depMode === "qris_pg" ? "Buat QRIS" : "Catat Setoran"}
              variant="primary"
              type="submit"
              icon={depMode === "qris_pg" ? <QrCode className="h-3.5 w-3.5" /> : <PiggyBank className="h-3.5 w-3.5" />}
              isLoading={creatingDep}
            />
          </div>
        </form>

        {/* Active QRIS Box with Auto-Detect Loading -> Green Checkmark #16A34A */}
        {activeQris && (
          <div className="flex flex-col items-center gap-4 rounded-xl border border-[var(--fos-border-strong)] bg-[var(--fos-surface-muted)] p-5 sm:flex-row">
            <div className="relative h-48 w-48 shrink-0 overflow-hidden rounded-xl border border-[var(--fos-border)] bg-white p-2">
              {qrisSeq.phase === "idle" &&
                (activeQris.qrImageUrl ? (
                  <img
                    src={activeQris.qrImageUrl}
                    alt={`QRIS ${activeQris.depositNumber}`}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-slate-500">
                    Buka tautan pembayaran QRIS
                  </div>
                ))}
              <QrisFrameStatusOverlay
                phase={qrisSeq.phase}
                confirmedTitle="Tabungan Diterima"
                confirmedSubtitle="Saldo kantong diperbarui"
              />
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="fos-mono font-bold">{activeQris.depositNumber}</span>
                <Badge label={qrisPaid ? "LUNAS" : "MENUNGGU SCAN"} variant={qrisPaid ? "success" : "warning"} />
              </div>
              <p className="fos-num text-lg font-bold">{fmtIdr(activeQris.amountIdr)}</p>
              <p className="text-[var(--fos-ink-muted)]">
                Scan dari GoPay/DANA/OVO/m-banking. Sistem otomatis mendeteksi status lunas dan langsung menambahkan ke kantong tabungan.
              </p>
              {activeQris.payUrl && !qrisPaid && (
                <a
                  href={activeQris.payUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold text-[var(--fos-info)] underline"
                >
                  Buka Halaman Invoice {activeQris.provider}
                </a>
              )}
            </div>
          </div>
        )}

        {/* Clearing Settlement Tracker */}
        {data.savingDeposits.some((d) => d.clearing_status === "awaiting_settlement") && (
          <div className="space-y-2 border-t border-[var(--fos-border)] pt-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--fos-warning)]">
              <AlertTriangle className="h-3.5 w-3.5" /> Piutang Clearing Settlement QRIS (Pindahkan ke Rekening Pribadi)
            </h3>
            <div className="space-y-1.5">
              {data.savingDeposits
                .filter((d) => d.status === "paid" && d.clearing_status === "awaiting_settlement")
                .map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--fos-border)] bg-[var(--fos-surface-muted)] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="fos-mono font-semibold">{d.deposit_number}</span> •{" "}
                      <span className="fos-num font-bold">{fmtIdr(d.amount_idr)}</span>{" "}
                      <span className="text-[var(--fos-ink-muted)]">({d.provider})</span>
                    </div>
                    <Button
                      label="Sudah Dipindah ke Rekening Pribadi"
                      variant="secondary"
                      size="sm"
                      icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      onClick={() => handleMarkCleared(d.id)}
                    />
                  </div>
                ))}
            </div>
          </div>
        )}
      </section>

      {/* Multi-Account Vault + Smart Saving Pockets */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Accounts */}
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold">
              <Wallet className="h-4 w-4" /> Multi-Account Vault ({activeAccounts.length} Akun)
            </h2>
            <Badge label="Watch-Only Crypto • 0 Private Key" variant="neutral" />
          </div>

          {activeAccounts.length > 0 && (
            <div className="fos-table-wrap" tabIndex={0} role="region" aria-label="Daftar rekening dan dompet">
              <table className="fos-table">
                <thead>
                  <tr>
                    <th>Akun & Institusi</th>
                    <th>Jenis</th>
                    <th className="text-right">Saldo</th>
                    <th className="text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {activeAccounts.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <p className="font-medium">{a.safe_alias}</p>
                        <p className="text-xs text-[var(--fos-ink-muted)]">
                          {a.institution || a.account_type}
                          {a.public_wallet_address ? ` • ${a.public_wallet_address.slice(0, 6)}...${a.public_wallet_address.slice(-4)}` : ""}
                        </p>
                      </td>
                      <td>
                        <Badge label={a.account_type} variant="neutral" />
                      </td>
                      <td className="fos-num text-right font-semibold">{fmtIdr(a.balance_idr)}</td>
                      <td className="text-right">
                        {reconcileId === a.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              value={reconcileActual}
                              onChange={(e) => setReconcileActual(e.target.value)}
                              placeholder="Saldo asli"
                              className="fos-num w-28 rounded border border-[var(--fos-border-strong)] px-2 py-1 text-xs"
                            />
                            <Button label="Simpan" size="sm" variant="primary" onClick={() => handleReconcile(a.id)} isLoading={reconciling} />
                            <Button label="Batal" size="sm" variant="secondary" onClick={() => setReconcileId(null)} />
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {a.account_type === "crypto_watch" && a.public_wallet_address && a.wallet_chain && (
                              <Button
                                label="Sync RPC"
                                size="sm"
                                variant="secondary"
                                icon={<RefreshCw className="h-3 w-3" />}
                                onClick={() => handleSyncWatchWallet(a.id, a.wallet_chain!, a.public_wallet_address!)}
                              />
                            )}
                            <Button
                              label="Cocokkan"
                              size="sm"
                              variant="secondary"
                              icon={<Scale className="h-3 w-3" />}
                              onClick={() => {
                                setReconcileId(a.id);
                                setReconcileActual(String(a.balance_idr));
                              }}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <form onSubmit={handleCreateAccount} className="space-y-3 rounded-xl border border-[var(--fos-border)] bg-[var(--fos-surface-muted)] p-4">
            <h3 className="text-xs font-semibold">Tambah Rekening / E-Wallet / Watch-Only Wallet</h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                required
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Nama / Alias aman (mis. BCA Gaji / SeaBank)"
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={accInst}
                onChange={(e) => setAccInst(e.target.value)}
                placeholder="Institusi (BCA, GoPay, Bibit, Phantom)"
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
              />
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as typeof accType)}
                className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
              >
                <option value="bank">Rekening Bank Pribadi</option>
                <option value="ewallet">E-Wallet (GoPay/DANA/OVO/ShopeePay)</option>
                <option value="cash">Uang Tunai</option>
                <option value="rdn">RDN / Sekuritas</option>
                <option value="business_op">Rekening Operasional EBRYSTORE</option>
                <option value="credit_card">Kartu Kredit / Paylater</option>
                <option value="crypto_watch">Dompet Crypto Watch-Only (Publik)</option>
              </select>
              <input
                type="number"
                value={accBal}
                onChange={(e) => setAccBal(e.target.value)}
                placeholder="Saldo awal (IDR)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
              />
            </div>

            {accType === "crypto_watch" && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <select
                  value={accChain}
                  onChange={(e) => setAccChain(e.target.value as SupportedWeb3Chain)}
                  className="rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
                >
                  <option value="solana">Solana</option>
                  <option value="base">Base</option>
                  <option value="bsc">BSC</option>
                  <option value="ethereum">Ethereum</option>
                </select>
                <input
                  type="text"
                  value={accWalletAddr}
                  onChange={(e) => setAccWalletAddr(e.target.value)}
                  placeholder="Alamat publik saja (jangan masukkan private key atau seed)"
                  className="fos-mono rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs sm:col-span-2"
                />
              </div>
            )}

            <Button
              label="Tambah Akun"
              variant="primary"
              size="sm"
              type="submit"
              icon={<Plus className="h-3.5 w-3.5" />}
              isLoading={savingAcc}
            />
          </form>
        </section>

        {/* Smart Saving Pockets */}
        <section className="fos-solid-card space-y-4 p-5 xl:col-span-5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <PiggyBank className="h-4 w-4" /> Smart Saving Pockets ({activePockets.length})
          </h2>

          <div className="space-y-3">
            {activePockets.map((p) => {
              const pct = p.target_idr > 0 ? Math.min(100, Math.round((p.current_idr / p.target_idr) * 100)) : 100;
              return (
                <div key={p.id} className="space-y-1.5 rounded-xl border border-[var(--fos-border)] p-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">{p.name}</span>
                    <div className="flex items-center gap-1">
                      {p.is_emergency_fund && <Badge label="Dana Darurat" variant="success" />}
                      {p.is_degen_bucket && <Badge label="Degen Cap" variant="warning" />}
                    </div>
                  </div>
                  <ProgressBar
                    label={p.name}
                    value={pct}
                    max={100}
                    variant={p.is_degen_bucket ? "warning" : pct >= 100 ? "success" : "accent"}
                    isLabelHidden
                  />
                  <div className="flex justify-between text-xs text-[var(--fos-ink-muted)]">
                    <span className="fos-num font-semibold text-[var(--fos-ink)]">{fmtIdr(p.current_idr)}</span>
                    <span className="fos-num">Target: {fmtIdr(p.target_idr)} ({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreatePocket} className="space-y-2.5 rounded-xl border border-[var(--fos-border)] bg-[var(--fos-surface-muted)] p-4">
            <h3 className="text-xs font-semibold">Buat Kantong Tujuan Baru</h3>
            <input
              type="text"
              required
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder="Nama kantong (mis. Dana Darurat / Upgrade Setup / Modal Koin Micin)"
              className="w-full rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={pTarget}
                onChange={(e) => setPTarget(e.target.value)}
                placeholder="Target (IDR)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
              />
              <input
                type="number"
                min={0}
                value={pCurrent}
                onChange={(e) => setPCurrent(e.target.value)}
                placeholder="Saldo awal (IDR)"
                className="fos-num rounded-lg border border-[var(--fos-border-strong)] bg-[var(--fos-surface)] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={pEmergency}
                  onChange={(e) => {
                    setPEmergency(e.target.checked);
                    if (e.target.checked) setPDegen(false);
                  }}
                />
                Tandai sebagai Dana Darurat
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={pDegen}
                  onChange={(e) => {
                    setPDegen(e.target.checked);
                    if (e.target.checked) setPEmergency(false);
                  }}
                />
                Kantong Risiko Tinggi (Koin Micin)
              </label>
            </div>
            <Button label="Buat Kantong" variant="primary" size="sm" type="submit" isLoading={savingPocket} />
          </form>
        </section>
      </div>
    </div>
  );
}
