import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Crosshair,
  Loader2,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";

import { fmtCompactUsd, useTrences } from "@/components/trences/trences-context";
import {
  SNIPER_100_CATALOG,
  SNIPER_100_MODULES,
  SNIPER_PRESETS,
  type SniperModuleId,
  type SniperProfileConfig,
} from "@/lib/trences-sniper-100";
import { runTrencesAutoSniperScan, saveTrencesSniperProfile } from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/sniper")({
  component: TrencesSniper100Page,
});

function TrencesSniper100Page() {
  const { data, chain, openTokenInspector, refresh } = useTrences();
  const saveFn = useServerFn(saveTrencesSniperProfile);
  const scanFn = useServerFn(runTrencesAutoSniperScan);

  const [draft, setDraft] = useState<SniperProfileConfig>(() => ({
    ...data.activeProfile,
    rules_config: {
      disabledRules: [...(data.activeProfile.rules_config?.disabledRules ?? [])],
      thresholds: { ...(data.activeProfile.rules_config?.thresholds ?? {}) },
    },
  }));
  const [selectedModule, setSelectedModule] = useState<"ALL" | SniperModuleId>("ALL");
  const [ruleSearch, setRuleSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    setDraft({
      ...data.activeProfile,
      rules_config: {
        disabledRules: [...(data.activeProfile.rules_config?.disabledRules ?? [])],
        thresholds: { ...(data.activeProfile.rules_config?.thresholds ?? {}) },
      },
    });
  }, [data.activeProfile]);

  const disabledSet = useMemo(
    () => new Set(draft.rules_config?.disabledRules ?? []),
    [draft.rules_config?.disabledRules],
  );

  const enabledCount = SNIPER_100_CATALOG.length - disabledSet.size;

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return SNIPER_100_CATALOG.filter((r) => {
      if (selectedModule !== "ALL" && r.moduleId !== selectedModule) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [selectedModule, ruleSearch]);

  const toggleRule = (ruleId: string) => {
    setDraft((prev) => {
      const nextDisabled = new Set(prev.rules_config?.disabledRules ?? []);
      if (nextDisabled.has(ruleId)) nextDisabled.delete(ruleId);
      else nextDisabled.add(ruleId);
      return {
        ...prev,
        preset_key: "custom",
        rules_config: {
          ...prev.rules_config,
          disabledRules: Array.from(nextDisabled),
        },
      };
    });
  };

  const setThreshold = (key: string, val: number) => {
    if (!Number.isFinite(val)) return;
    setDraft((prev) => ({
      ...prev,
      preset_key: "custom",
      rules_config: {
        ...prev.rules_config,
        thresholds: {
          ...(prev.rules_config?.thresholds ?? {}),
          [key]: val,
        },
      },
    }));
  };

  const applyPreset = (key: keyof typeof SNIPER_PRESETS) => {
    const p = SNIPER_PRESETS[key];
    setDraft((prev) => ({
      ...p,
      id: prev.id,
      rules_config: {
        disabledRules: [...(p.rules_config.disabledRules ?? [])],
        thresholds: { ...(p.rules_config.thresholds ?? {}) },
      },
    }));
    toast.info(`Preset "${p.name}" dimuat — klik Simpan Profil untuk menyimpan.`);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const uuidOk = draft.id && /^[0-9a-f-]{36}$/i.test(draft.id);
      const res = await saveFn({
        data: {
          ...(uuidOk ? { id: draft.id } : {}),
          name: draft.name.trim() || "Sniper Anti-Rug 100",
          preset_key: draft.preset_key,
          is_active: true,
          execution_mode: draft.execution_mode,
          chain: draft.chain,
          target_stage: draft.target_stage,
          buy_amount_sol: draft.buy_amount_sol,
          max_slippage_bps: Math.round(draft.max_slippage_bps),
          priority_fee_tier: draft.priority_fee_tier,
          anti_mev_enabled: draft.anti_mev_enabled,
          jito_tip_sol: draft.jito_tip_sol,
          tp1_pct: draft.tp1_pct,
          tp2_pct: draft.tp2_pct,
          tp3_pct: draft.tp3_pct,
          sl_pct: draft.sl_pct,
          trailing_sl_pct: draft.trailing_sl_pct,
          dev_dump_exit_enabled: draft.dev_dump_exit_enabled,
          min_sniper_score: Math.round(draft.min_sniper_score),
          rules_config: {
            disabledRules: draft.rules_config?.disabledRules ?? [],
            thresholds: draft.rules_config?.thresholds ?? {},
          },
        },
      });
      if (res.ok) {
        toast.success("Profil 100-Rule Anti-Rug Auto-Sniper berhasil disimpan.");
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleScanNow = async () => {
    setScanning(true);
    try {
      const res = await scanFn({
        data: {
          chain,
          maxCandidates: 5,
          autoExecutePaper: draft.execution_mode === "paper_auto",
        },
      });
      if (res.ok) {
        toast.success(
          `Scan 100-Rule selesai: ${res.scannedCount} token dipindai • ${res.snipedCount} lulus • ${res.blockedCount} diblokir rug.`,
        );
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Sniper Header & Presets */}
      <section className="trn-panel p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="trn-pill-cyan trn-mono rounded px-2 py-0.5 text-[11px] font-bold">
                100 FITUR ANTI-RUG SNIPER
              </span>
              <span className="trn-pill-green trn-mono rounded px-2 py-0.5 text-[11px] font-bold">
                {enabledCount}/100 AKTIF
              </span>
              <span className="trn-mono rounded bg-white/8 px-2 py-0.5 text-[11px] text-slate-300">
                100% NON-CUSTODIAL • DEFENSIVE ONLY
              </span>
            </div>
            <h1 className="mt-2 text-lg font-bold text-white">
              Pump.fun Anti-Rug Pull Auto-Sniper Engine (SN001–SN100)
            </h1>
            <p className="mt-0.5 text-xs text-[var(--trn-ink-muted)]">
              Mesin sniper defensif 10 modul × 10 aturan nyata untuk berburu koin bersih, menolak honeypot/freeze/bundler/rugger,
              dan mengeksekusi TP1 Moonbag + Trailing SL + Emergency Dev-Dump Exit secara disiplin.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Simpan Profil
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScanNow()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
              Jalankan Scan Sekarang
            </button>
          </div>
        </div>

        {/* Preset Quick Loaders */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--trn-border)] pt-3">
          <span className="text-[11px] font-semibold text-[var(--trn-ink-dim)]">Preset Cepat:</span>
          {(
            [
              ["ultra_safe_anti_rug", "Ultra-Safe Anti-Rug 100"],
              ["balanced_migration", "Balanced Migration Sniper"],
              ["early_trench_paper", "Early Trench Paper Lab"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                draft.preset_key === key
                  ? "border-sky-400/60 bg-sky-500/20 text-sky-200"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Core Execution & TP/SL Parameter Grid */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Mode Eksekusi</span>
            <select
              value={draft.execution_mode}
              onChange={(e) =>
                setDraft((p) => ({ ...p, execution_mode: e.target.value as SniperProfileConfig["execution_mode"] }))
              }
              className="w-full rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="paper_auto">Shadow Paper Auto-Sniper</option>
              <option value="guided_non_custodial">Guided Non-Custodial Queue</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Target Stage</span>
            <select
              value={draft.target_stage}
              onChange={(e) =>
                setDraft((p) => ({ ...p, target_stage: e.target.value as SniperProfileConfig["target_stage"] }))
              }
              className="w-full rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="all">Semua Kolom Pulse</option>
              <option value="new_pairs">New Pairs (Early)</option>
              <option value="final_stretch">Final Stretch (75-99%)</option>
              <option value="migrated">Migrated DEX Only</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Buy Size (SOL)</span>
            <input
              type="number"
              step={0.05}
              min={0.01}
              max={100}
              value={draft.buy_amount_sol}
              onChange={(e) => setDraft((p) => ({ ...p, buy_amount_sol: Number(e.target.value) || 0.1 }))}
              className="trn-mono w-full rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 py-1.5 text-xs text-white"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Slippage (bps)</span>
            <input
              type="number"
              step={25}
              min={10}
              max={2500}
              value={draft.max_slippage_bps}
              onChange={(e) => setDraft((p) => ({ ...p, max_slippage_bps: Number(e.target.value) || 250 }))}
              className="trn-mono w-full rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 py-1.5 text-xs text-white"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Min Sniper Score</span>
            <input
              type="number"
              step={1}
              min={40}
              max={100}
              value={draft.min_sniper_score}
              onChange={(e) => setDraft((p) => ({ ...p, min_sniper_score: Number(e.target.value) || 75 }))}
              className="trn-mono w-full rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 py-1.5 text-xs text-white"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Priority Fee Tier</span>
            <select
              value={draft.priority_fee_tier}
              onChange={(e) =>
                setDraft((p) => ({ ...p, priority_fee_tier: e.target.value as SniperProfileConfig["priority_fee_tier"] }))
              }
              className="w-full rounded-md border border-[var(--trn-border-strong)] bg-black/60 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="normal">Normal</option>
              <option value="fast">Fast</option>
              <option value="turbo">Turbo (Jito)</option>
            </select>
          </label>
        </div>

        {/* TP / SL / MEV Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-emerald-400">TP1 Moonbag (%)</span>
            <input
              type="number"
              value={draft.tp1_pct}
              onChange={(e) => setDraft((p) => ({ ...p, tp1_pct: Number(e.target.value) || 100 }))}
              className="trn-mono w-full rounded-md border border-emerald-500/30 bg-black/60 px-2.5 py-1.5 text-xs text-emerald-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-emerald-400">TP2 Scale-Out (%)</span>
            <input
              type="number"
              value={draft.tp2_pct}
              onChange={(e) => setDraft((p) => ({ ...p, tp2_pct: Number(e.target.value) || 250 }))}
              className="trn-mono w-full rounded-md border border-emerald-500/30 bg-black/60 px-2.5 py-1.5 text-xs text-emerald-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-emerald-400">TP3 Runner (%)</span>
            <input
              type="number"
              value={draft.tp3_pct}
              onChange={(e) => setDraft((p) => ({ ...p, tp3_pct: Number(e.target.value) || 500 }))}
              className="trn-mono w-full rounded-md border border-emerald-500/30 bg-black/60 px-2.5 py-1.5 text-xs text-emerald-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-red-400">Hard Stop-Loss (%)</span>
            <input
              type="number"
              value={draft.sl_pct}
              onChange={(e) => setDraft((p) => ({ ...p, sl_pct: Number(e.target.value) || 25 }))}
              className="trn-mono w-full rounded-md border border-red-500/30 bg-black/60 px-2.5 py-1.5 text-xs text-red-300"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[11px] text-amber-400">Trailing SL (%)</span>
            <input
              type="number"
              value={draft.trailing_sl_pct}
              onChange={(e) => setDraft((p) => ({ ...p, trailing_sl_pct: Number(e.target.value) || 18 }))}
              className="trn-mono w-full rounded-md border border-amber-500/30 bg-black/60 px-2.5 py-1.5 text-xs text-amber-300"
            />
          </label>
          <div className="flex flex-col justify-end gap-1.5 text-xs">
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={draft.anti_mev_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, anti_mev_enabled: e.target.checked }))}
                className="accent-sky-400"
              />
              Jito Anti-MEV
            </label>
            <label className="inline-flex items-center gap-2 text-[11px] text-slate-200">
              <input
                type="checkbox"
                checked={draft.dev_dump_exit_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, dev_dump_exit_enabled: e.target.checked }))}
                className="accent-emerald-400"
              />
              Emergency Dev-Dump Exit
            </label>
          </div>
        </div>
      </section>

      {/* 100-Feature Interactive Control Matrix */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[var(--trn-cyan)]" />
            <h2 className="text-sm font-bold text-white">
              Matriks 100 Fitur Anti-Rug Auto-Sniper (SN001–SN100)
            </h2>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
            <input
              type="search"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder="Cari aturan (mis. SN021, honeypot, bundler)..."
              aria-label="Cari aturan sniper"
              className="h-8 w-full rounded-md border border-[var(--trn-border-strong)] bg-black/50 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500"
            />
          </div>
        </div>

        {/* Module Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedModule("ALL")}
            className={`trn-mono rounded-md px-2.5 py-1 text-[11px] font-bold ${
              selectedModule === "ALL"
                ? "bg-white/15 text-white"
                : "bg-white/5 text-[var(--trn-ink-muted)] hover:bg-white/10"
            }`}
          >
            SEMUA (100)
          </button>
          {SNIPER_100_MODULES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedModule(m.id)}
              className={`trn-mono rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                selectedModule === m.id
                  ? "bg-sky-500/25 text-[var(--trn-cyan)] ring-1 ring-sky-400/40"
                  : "bg-white/5 text-[var(--trn-ink-muted)] hover:bg-white/10"
              }`}
            >
              {m.code} {m.range}
            </button>
          ))}
        </div>

        {/* Rule Cards Grid */}
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {filteredRules.map((rule) => {
            const enabled = !disabledSet.has(rule.id);
            const currentVal = rule.thresholdKey
              ? (draft.rules_config?.thresholds?.[rule.thresholdKey] ?? rule.defaultThreshold ?? 0)
              : undefined;

            return (
              <div
                key={rule.id}
                className={`trn-card p-3 flex flex-col justify-between gap-2 ${
                  enabled ? "" : "opacity-55"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="trn-mono rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-bold text-[var(--trn-cyan)]">
                        {rule.id}
                      </span>
                      <span
                        className={`trn-mono rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          rule.severity === "hard_block"
                            ? "trn-pill-red"
                            : rule.severity === "guardrail"
                              ? "trn-pill-amber"
                              : rule.severity === "signal"
                                ? "trn-pill-green"
                                : "trn-pill-cyan"
                        }`}
                      >
                        {rule.severity.replace("_", " ")}
                      </span>
                    </div>
                    <h3 className="mt-1 text-xs font-semibold text-white">{rule.name}</h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--trn-ink-muted)]">
                      {rule.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`Aktifkan aturan ${rule.id} ${rule.name}`}
                    onClick={() => toggleRule(rule.id)}
                    className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      enabled ? "bg-emerald-500" : "bg-slate-700"
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-white transition-transform ${
                        enabled ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {rule.thresholdKey && currentVal !== undefined && (
                  <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px]">
                    <span className="text-[var(--trn-ink-dim)]">Ambang ({rule.shortLabel}):</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={rule.min}
                        max={rule.max}
                        step={rule.step ?? 1}
                        disabled={!enabled}
                        value={currentVal}
                        onChange={(e) => setThreshold(rule.thresholdKey!, Number(e.target.value))}
                        className="trn-mono w-24 rounded border border-white/15 bg-black/60 px-2 py-0.5 text-right text-xs text-white"
                      />
                      {rule.thresholdUnit && (
                        <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                          {rule.thresholdUnit}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Immutable Sniper Decision Feed (SN100) */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-white">
              Log Keputusan Auto-Sniper 100-Rule (SN100 Immutable Audit)
            </h2>
            <p className="text-[11px] text-[var(--trn-ink-dim)]">
              Setiap token yang dievaluasi—baik yang lolos snipe maupun yang diblokir anti-rug—tercatat permanen di sini.
            </p>
          </div>
          <span className="trn-mono text-xs text-[var(--trn-ink-muted)]">
            {data.executions.length} catatan terbaru
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Tabel log eksekusi Auto-Sniper"
          className="trn-scroll-table rounded-lg border border-[var(--trn-border)]"
        >
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="bg-white/5 text-[10px] uppercase tracking-wider text-[var(--trn-ink-muted)]">
              <tr>
                <th className="px-3 py-2">Token</th>
                <th className="px-3 py-2">Keputusan</th>
                <th className="px-3 py-2 text-right">Sniper / Safety</th>
                <th className="px-3 py-2 text-right">Rules Pass</th>
                <th className="px-3 py-2 text-right">MCap / Liq</th>
                <th className="px-3 py-2">Ringkasan Evaluasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {data.executions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-[var(--trn-ink-dim)]">
                    Belum ada riwayat scan Auto-Sniper. Klik &ldquo;Jalankan Scan Sekarang&rdquo; untuk menguji 100 aturan pada feed on-chain live.
                  </td>
                </tr>
              ) : (
                data.executions.map((ex) => (
                  <tr key={ex.id} className="hover:bg-white/5">
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => openTokenInspector(ex.chain, ex.token_address)}
                        className="text-left hover:text-[var(--trn-cyan)]"
                      >
                        <div className="trn-mono font-bold text-white">${ex.token_symbol}</div>
                        <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                          {ex.token_address.slice(0, 6)}…{ex.token_address.slice(-4)} • {ex.stage}
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`trn-mono inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                          ex.decision === "SNIPED_PAPER" || ex.decision === "QUEUED_NON_CUSTODIAL"
                            ? "trn-pill-green"
                            : ex.decision === "BLOCKED_ANTI_RUG"
                              ? "trn-pill-red"
                              : "trn-pill-amber"
                        }`}
                      >
                        {ex.decision === "BLOCKED_ANTI_RUG" ? (
                          <ShieldAlert className="h-3 w-3" />
                        ) : ex.decision === "SNIPED_PAPER" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <ShieldCheck className="h-3 w-3" />
                        )}
                        {ex.decision}
                      </span>
                    </td>
                    <td className="trn-mono px-3 py-2 text-right">
                      <span className="font-bold text-white">{ex.sniper_score}</span>
                      <span className="text-[var(--trn-ink-dim)]"> / {ex.safety_score}</span>
                    </td>
                    <td className="trn-mono px-3 py-2 text-right text-emerald-400">
                      {ex.rules_passed_count}/{ex.rules_evaluated_count}
                    </td>
                    <td className="trn-mono px-3 py-2 text-right text-[var(--trn-ink-muted)]">
                      {fmtCompactUsd(ex.market_cap_usd)} / {fmtCompactUsd(ex.liquidity_usd)}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-[var(--trn-ink-muted)] max-w-md truncate">
                      {ex.summary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
