import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Loader2, RefreshCw, Search } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { fmtCompactUsd, shortAddr, useTrences } from "@/components/trences/trences-context";
import {
  SNIPER_100_CATALOG,
  SNIPER_100_MODULES,
  SNIPER_PRESETS,
  type SniperModuleId,
  type SniperProfileConfig,
} from "@/lib/trences-sniper-100";
import {
  getTrencesJitoEngineFn,
  runTrencesAutoSniperScan,
  saveTrencesSniperProfile,
} from "@/lib/trences.functions";

export const Route = createFileRoute("/as/trences/sniper")({
  component: TrencesSniper100Page,
});

function TrencesSniper100Page() {
  const { data, chain, openTokenInspector, refresh } = useTrences();
  const saveFn = useServerFn(saveTrencesSniperProfile);
  const scanFn = useServerFn(runTrencesAutoSniperScan);
  const jitoFn = useServerFn(getTrencesJitoEngineFn);

  const {
    data: jitoRes,
    isFetching: jitoFetching,
    refetch: refetchJito,
  } = useQuery({
    queryKey: ["trences-jito-engine"],
    queryFn: () => jitoFn(),
    staleTime: 45_000,
    refetchInterval: 60_000,
  });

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
    toast.info(`Preset "${p.name}" dimuat. Klik Simpan Profil untuk menerapkan.`);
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
        toast.success("Profil 100-Rule Anti-Rug Auto-Sniper disimpan.");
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
          `Scan 100-Rule selesai: ${res.scannedCount} dipindai, ${res.snipedCount} lulus, ${res.blockedCount} diblokir rug.`,
        );
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setScanning(false);
    }
  };

  const { ticker } = data;

  return (
    <div className="space-y-3">
      {/* Execution Parameters & Live Jito Tip Floor */}
      <section className="trn-panel p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="trn-display text-sm font-bold text-[var(--trn-ink)]">
                Auto-Sniper 100-Rule Anti-Rug Engine (SN001-SN100)
              </h1>
              <span className="trn-tag trn-tag-up trn-mono">{enabledCount}/100 AKTIF</span>
              <span className="trn-tag trn-mono">NON-CUSTODIAL / DEFENSIVE ONLY</span>
            </div>
            <p className="mt-1 text-xs text-[var(--trn-ink-muted)]">
              Mesin filter defensif 10 modul x 10 aturan nyata untuk menyaring honeypot, freeze/mint authority, bundler,
              dan rugger dengan eksekusi TP1 Moonbag + Hard SL + Trailing SL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="trn-btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Simpan Profil
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScanNow()}
              className="trn-btn-buy inline-flex h-8 items-center gap-1.5 px-3 text-xs disabled:opacity-50"
            >
              {scanning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Jalankan Scan Live
            </button>
          </div>
        </div>

        {/* Presets + Live Jito MEV Tip Floor Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--trn-border)] pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--trn-ink-dim)]">Preset:</span>
            {(
              [
                ["ultra_safe_anti_rug", "Ultra-Safe 100"],
                ["balanced_migration", "Balanced Migration"],
                ["early_trench_paper", "Early Trench Lab"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`rounded-lg px-3 py-1.5 text-[11px] font-medium ${
                  draft.preset_key === key
                    ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                    : "trn-btn-subtle text-[var(--trn-ink-muted)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="trn-mono flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-[var(--trn-ink-dim)]">Live Jito Tip Floor:</span>
            {[
              { label: "P50", val: ticker.jitoTipP50Sol },
              { label: "P75", val: ticker.jitoTipP75Sol },
              { label: "P95", val: ticker.jitoTipP95Sol },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={item.val === null}
                onClick={() => {
                  if (item.val !== null) {
                    const rounded = Number(item.val.toFixed(6));
                    setDraft((p) => ({ ...p, jito_tip_sol: rounded, anti_mev_enabled: true }));
                    toast.success(`Jito Tip diset ke ${item.label} (${rounded} SOL).`);
                  }
                }}
                className="trn-btn-subtle px-2 py-0.5 text-[10px] disabled:opacity-40"
              >
                {item.label}: {item.val !== null ? `${item.val.toFixed(5)} SOL` : "N/A"}
              </button>
            ))}
          </div>
        </div>

        {/* Execution Parameter Grid */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6 text-xs">
          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Mode Eksekusi</span>
            <select
              value={draft.execution_mode}
              onChange={(e) =>
                setDraft((p) => ({ ...p, execution_mode: e.target.value as SniperProfileConfig["execution_mode"] }))
              }
              className="trn-input h-8 w-full px-2 text-xs"
            >
              <option value="paper_auto">Shadow Paper Auto</option>
              <option value="guided_non_custodial">Guided Non-Custodial</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Target Stage</span>
            <select
              value={draft.target_stage}
              onChange={(e) =>
                setDraft((p) => ({ ...p, target_stage: e.target.value as SniperProfileConfig["target_stage"] }))
              }
              className="trn-input h-8 w-full px-2 text-xs"
            >
              <option value="all">Semua Kolom Pulse</option>
              <option value="new_pairs">New Pairs</option>
              <option value="final_stretch">Final Stretch</option>
              <option value="migrated">Migrated DEX</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Buy Size (SOL)</span>
            <input
              type="number"
              step={0.05}
              min={0.01}
              max={100}
              value={draft.buy_amount_sol}
              onChange={(e) => setDraft((p) => ({ ...p, buy_amount_sol: Number(e.target.value) || 0.1 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Slippage (bps)</span>
            <input
              type="number"
              step={25}
              min={10}
              max={2500}
              value={draft.max_slippage_bps}
              onChange={(e) => setDraft((p) => ({ ...p, max_slippage_bps: Number(e.target.value) || 250 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Jito Tip (SOL)</span>
            <input
              type="number"
              step={0.0005}
              min={0}
              max={1}
              value={draft.jito_tip_sol}
              onChange={(e) => setDraft((p) => ({ ...p, jito_tip_sol: Number(e.target.value) || 0 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-ink-muted)]">Min Sniper Score</span>
            <input
              type="number"
              min={40}
              max={100}
              value={draft.min_sniper_score}
              onChange={(e) => setDraft((p) => ({ ...p, min_sniper_score: Number(e.target.value) || 75 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-up)]">TP1 Moonbag (%)</span>
            <input
              type="number"
              value={draft.tp1_pct}
              onChange={(e) => setDraft((p) => ({ ...p, tp1_pct: Number(e.target.value) || 100 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-up)]">TP2 Scale-Out (%)</span>
            <input
              type="number"
              value={draft.tp2_pct}
              onChange={(e) => setDraft((p) => ({ ...p, tp2_pct: Number(e.target.value) || 250 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-up)]">TP3 Runner (%)</span>
            <input
              type="number"
              value={draft.tp3_pct}
              onChange={(e) => setDraft((p) => ({ ...p, tp3_pct: Number(e.target.value) || 500 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-down)]">Hard SL (%)</span>
            <input
              type="number"
              value={draft.sl_pct}
              onChange={(e) => setDraft((p) => ({ ...p, sl_pct: Number(e.target.value) || 25 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] text-[var(--trn-warn)]">Trailing SL (%)</span>
            <input
              type="number"
              value={draft.trailing_sl_pct}
              onChange={(e) => setDraft((p) => ({ ...p, trailing_sl_pct: Number(e.target.value) || 18 }))}
              className="trn-input trn-mono h-8 w-full px-2 text-xs"
            />
          </label>

          <div className="flex flex-col justify-end gap-1.5 text-[11px]">
            <label className="inline-flex items-center gap-1.5 text-[var(--trn-ink-muted)]">
              <input
                type="checkbox"
                checked={draft.anti_mev_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, anti_mev_enabled: e.target.checked }))}
                className="accent-[var(--trn-accent)]"
              />
              Jito Anti-MEV
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--trn-ink-muted)]">
              <input
                type="checkbox"
                checked={draft.dev_dump_exit_enabled}
                onChange={(e) => setDraft((p) => ({ ...p, dev_dump_exit_enabled: e.target.checked }))}
                className="accent-[var(--trn-up)]"
              />
              Dev-Dump Exit
            </label>
          </div>
        </div>
      </section>

      {/* Live Jito Block Engine Regional RTT & Tip Accounts (W3-084 / W3-087) */}
      <section className="trn-panel p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">
              Jito Block Engine Regional RTT &amp; Tip Accounts
            </h2>
            <span className="trn-tag trn-mono">MAINNET MEV SHIELD LIVE</span>
          </div>
          <button
            type="button"
            onClick={() => void refetchJito()}
            className="trn-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold"
          >
            <RefreshCw className={`h-3 w-3 ${jitoFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            Ukur Ulang RTT
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 text-xs">
          {(jitoRes && jitoRes.ok ? jitoRes.status.regions : []).map((reg, idx) => (
            <div key={reg.host} className="trn-card px-2.5 py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-[var(--trn-ink)]">{reg.name}</span>
                <span className={`trn-tag trn-mono ${reg.ok ? (idx === 0 ? "trn-tag-up" : "trn-tag-accent") : "trn-tag-down"}`}>
                  {reg.ok && reg.latencyMs !== null ? `${reg.latencyMs} ms` : "OFFLINE"}
                </span>
              </div>
              <div className="trn-mono mt-1 truncate text-[10px] text-[var(--trn-ink-dim)]">{reg.host}</div>
            </div>
          ))}
        </div>

        {jitoRes && jitoRes.ok && jitoRes.status.tipAccounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--trn-border)] pt-2 text-[10px]">
            <span className="text-[var(--trn-ink-dim)] font-semibold">Tip Accounts ({jitoRes.status.tipAccounts.length}):</span>
            {jitoRes.status.tipAccounts.slice(0, 4).map((acc) => (
              <button
                key={acc}
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(acc);
                  toast.success("Alamat Jito Tip Account disalin.");
                }}
                className="trn-btn-subtle trn-mono inline-flex items-center gap-1 px-2 py-0.5 text-[10px]"
              >
                {shortAddr(acc, 5, 4)}
                <Copy className="h-2.5 w-2.5" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Dense Flat Table for All 100 Sniper Rules (Replaces Card Bloat) */}
      <section className="trn-panel overflow-hidden">
        <div className="trn-surface-bar flex flex-wrap items-center justify-between gap-2 border-b border-[var(--trn-border)] px-3 py-2.5">
          <div className="trn-scroll-x flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedModule("ALL")}
              className={`trn-mono rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                selectedModule === "ALL" ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]" : "text-[var(--trn-ink-muted)] hover:text-[var(--trn-ink)]"
              }`}
            >
              Semua (100)
            </button>
            {SNIPER_100_MODULES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedModule(m.id)}
                className={`trn-mono shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                  selectedModule === m.id
                    ? "bg-[var(--trn-pill-bg)] text-[var(--trn-pill-fg)]"
                    : "text-[var(--trn-ink-dim)] hover:text-[var(--trn-ink)]"
                }`}
              >
                {m.code}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--trn-ink-dim)]" />
            <input
              type="search"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder="Cari rule (SN021, honeypot, bundler)..."
              aria-label="Cari aturan sniper 100"
              className="trn-input h-8 w-full pl-8 pr-2.5 text-xs"
            />
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel konfigurasi 100 fitur Auto-Sniper" className="trn-scroll-x max-h-[520px] overflow-y-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="trn-surface-bar sticky top-0 border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
              <tr>
                <th className="px-3 py-2 w-20">ID</th>
                <th className="px-3 py-2">Aturan &amp; Deskripsi</th>
                <th className="px-3 py-2 w-28">Severity</th>
                <th className="px-3 py-2 w-44 text-right">Ambang Batas</th>
                <th className="px-3 py-2 w-20 text-right">Aktif</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--trn-border)]">
              {filteredRules.map((rule) => {
                const enabled = !disabledSet.has(rule.id);
                const currentVal = rule.thresholdKey
                  ? (draft.rules_config?.thresholds?.[rule.thresholdKey] ?? rule.defaultThreshold ?? 0)
                  : undefined;

                return (
                  <tr key={rule.id} className={`hover:bg-[var(--trn-row-hover)] ${enabled ? "" : "opacity-50"}`}>
                    <td className="trn-mono px-3 py-2 font-bold text-[var(--trn-accent)]">{rule.id}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[var(--trn-ink)]">{rule.name}</div>
                      <div className="text-[11px] text-[var(--trn-ink-dim)]">{rule.description}</div>
                    </td>
                    <td className="trn-mono px-3 py-2 text-[10px] uppercase">
                      <span
                        className={
                          rule.severity === "hard_block"
                            ? "text-[var(--trn-down)] font-bold"
                            : rule.severity === "guardrail"
                              ? "text-[var(--trn-warn)]"
                              : rule.severity === "signal"
                                ? "text-[var(--trn-up)]"
                                : "text-[var(--trn-ink-muted)]"
                        }
                      >
                        {rule.severity.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {rule.thresholdKey && currentVal !== undefined ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min={rule.min}
                            max={rule.max}
                            step={rule.step ?? 1}
                            disabled={!enabled}
                            aria-label={`Ambang ${rule.id}`}
                            value={currentVal}
                            onChange={(e) => setThreshold(rule.thresholdKey!, Number(e.target.value))}
                            className="trn-input trn-mono h-7 w-20 px-2 text-right text-xs"
                          />
                          {rule.thresholdUnit && (
                            <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                              {rule.thresholdUnit}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">BOOL</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`Toggle ${rule.id}`}
                        onClick={() => toggleRule(rule.id)}
                        className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                          enabled ? "bg-[var(--trn-up)]" : "bg-[var(--trn-border-strong)]"
                        }`}
                      >
                        <span
                          className={`h-4 w-4 rounded-full bg-[var(--trn-panel)] transition-transform ${
                            enabled ? "translate-x-4" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Execution Log (SN100) */}
      <section className="trn-panel overflow-hidden">
        <div className="trn-surface-bar flex items-center justify-between border-b border-[var(--trn-border)] px-3 py-2">
          <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">
            Log Keputusan Auto-Sniper 100-Rule (SN100 Immutable Audit)
          </h2>
          <span className="trn-mono text-[11px] text-[var(--trn-ink-dim)]">
            {data.executions.length} catatan
          </span>
        </div>

        <div tabIndex={0} role="region" aria-label="Tabel log eksekusi Auto-Sniper" className="trn-scroll-x">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
              <tr>
                <th className="px-3 py-2">Token</th>
                <th className="px-3 py-2">Keputusan</th>
                <th className="px-3 py-2 text-right">Sniper / Safety</th>
                <th className="px-3 py-2 text-right">Pass</th>
                <th className="px-3 py-2 text-right">MCap / Liq</th>
                <th className="px-3 py-2">Ringkasan</th>
              </tr>
            </thead>
            <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
              {data.executions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-[var(--trn-ink-dim)]">
                    Belum ada riwayat scan. Klik Jalankan Scan Live untuk mengevaluasi pasangan terbaru.
                  </td>
                </tr>
              ) : (
                data.executions.map((ex) => (
                  <tr key={ex.id} className="hover:bg-[var(--trn-row-hover)]">
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => openTokenInspector(ex.chain, ex.token_address)}
                        className="text-left hover:text-[var(--trn-accent)]"
                      >
                        <div className="font-bold text-[var(--trn-ink)]">${ex.token_symbol}</div>
                        <div className="text-[10px] text-[var(--trn-ink-dim)]">
                          {shortAddr(ex.token_address)} | {ex.stage}
                        </div>
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`trn-tag ${
                          ex.decision === "SNIPED_PAPER" || ex.decision === "QUEUED_NON_CUSTODIAL"
                            ? "trn-tag-up"
                            : ex.decision === "BLOCKED_ANTI_RUG"
                              ? "trn-tag-down"
                              : "trn-tag-warn"
                        }`}
                      >
                        {ex.decision}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className="font-bold text-[var(--trn-ink)]">{ex.sniper_score}</span>
                      <span className="text-[var(--trn-ink-dim)]"> / {ex.safety_score}</span>
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--trn-up)]">
                      {ex.rules_passed_count}/{ex.rules_evaluated_count}
                    </td>
                    <td className="px-3 py-2 text-right text-[var(--trn-ink-muted)]">
                      {fmtCompactUsd(ex.market_cap_usd)} / {fmtCompactUsd(ex.liquidity_usd)}
                    </td>
                    <td className="px-3 py-2 font-sans text-[11px] text-[var(--trn-ink-muted)] max-w-md truncate">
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
