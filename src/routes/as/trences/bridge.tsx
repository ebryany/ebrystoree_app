import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeftRight, ExternalLink, Loader2, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { toast } from "sonner";

import { useTrencesEvmWallet } from "@/components/trences/evm-wallet-provider";
import { fmtCompactUsd, shortAddr } from "@/components/trences/trences-context";
import type { SupportedWeb3Chain } from "@/lib/owner-finance-web3.server";
import type { BridgeQuoteSummary, EvmChainKey } from "@/lib/trences-web3-pro.server";
import {
  decodeTrencesEvmCalldataFn,
  getTrencesBridgeQuoteFn,
  getTrencesEvmOverviewFn,
} from "@/lib/trences.functions";
import { safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/as/trences/bridge")({
  component: TrencesBridgeAndEvmPage,
});

function TrencesBridgeAndEvmPage() {
  const evmWallet = useTrencesEvmWallet();
  const getEvmFn = useServerFn(getTrencesEvmOverviewFn);
  const getBridgeQuoteFn = useServerFn(getTrencesBridgeQuoteFn);
  const decodeFn = useServerFn(decodeTrencesEvmCalldataFn);

  const [evmChain, setEvmChain] = useState<EvmChainKey>("base");
  const [watchEvmAddr, setWatchEvmAddr] = useState("");
  const [srcChain, setSrcChain] = useState<SupportedWeb3Chain>("solana");
  const [dstChain, setDstChain] = useState<SupportedWeb3Chain>("base");
  const [amountIn, setAmountIn] = useState<number>(1);
  const [bridgeQuote, setBridgeQuote] = useState<BridgeQuoteSummary | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);

  const [hexInput, setHexInput] = useState("0x095ea7b3");
  const [decodedResult, setDecodedResult] = useState<{ selector: string; matches: string[] } | null>(null);
  const [decodeBusy, setDecodeBusy] = useState(false);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);

  const activeEvmAddr =
    /^0x[a-fA-F0-9]{40}$/.test(watchEvmAddr.trim()) ? watchEvmAddr.trim() : evmWallet.evmAddress ?? undefined;

  const {
    data: evmRes,
    isLoading: evmLoading,
    isFetching: evmFetching,
    refetch: refetchEvm,
  } = useQuery({
    queryKey: ["trences-evm-overview", evmChain, activeEvmAddr ?? "none"],
    queryFn: () =>
      getEvmFn({
        data: {
          evmChain,
          ...(activeEvmAddr ? { evmAddress: activeEvmAddr } : {}),
        },
      }),
    staleTime: 20_000,
  });

  const networks = evmRes && evmRes.ok ? evmRes.networks : [];
  const walletData = evmRes && evmRes.ok ? evmRes.walletData : null;

  const handleFetchBridgeQuote = async (e: FormEvent) => {
    e.preventDefault();
    if (srcChain === dstChain) {
      toast.error("Pilih jaringan asal dan tujuan yang berbeda.");
      return;
    }
    setQuoteBusy(true);
    try {
      const res = await getBridgeQuoteFn({
        data: { srcChain, dstChain, amountIn },
      });
      if (res.ok) {
        setBridgeQuote(res.quote);
      } else {
        toast.error(res.error);
        setBridgeQuote(null);
      }
    } finally {
      setQuoteBusy(false);
    }
  };

  const handleDecodeCalldata = async (e: FormEvent) => {
    e.preventDefault();
    setDecodeBusy(true);
    try {
      const res = await decodeFn({ data: { hexInput } });
      if (res.ok) {
        setDecodedResult(res.decoded);
      } else {
        toast.error(res.error);
      }
    } finally {
      setDecodeBusy(false);
    }
  };

  const handleRevoke = async (row: {
    chainId: number;
    tokenAddress: string;
    spenderAddress: string;
    tokenSymbol: string;
    spenderName: string;
  }) => {
    const key = `${row.tokenAddress}-${row.spenderAddress}`;
    setRevokingKey(key);
    try {
      const tx = await evmWallet.revokeErc20Allowance(row);
      if (tx) await refetchEvm();
    } finally {
      setRevokingKey(null);
    }
  };

  const debridgeAppUrl = safeExternalHref("https://app.debridge.finance/");

  return (
    <div className="space-y-4">
      {/* Multi-Chain EVM Gas Telemetry & EIP-6963 Wallet Header */}
      <section className="trn-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="trn-display text-sm font-bold text-[var(--trn-ink)]">
              Cross-Chain Bridge (deBridge DLN) &amp; EVM Security Desk
            </h1>
            <p className="mt-0.5 text-xs text-[var(--trn-ink-muted)]">
              Quote lintas-chain live, koneksi EVM EIP-6963 (MetaMask/Rabby), pemindai ERC-20 Allowance &amp; 1-Klik Revoke(0), serta OpenChain Calldata Decoder.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {evmWallet.evmAddress ? (
              <>
                <span className="trn-tag trn-tag-up trn-mono">
                  {evmWallet.evmWalletName}: {shortAddr(evmWallet.evmAddress, 6, 4)}
                </span>
                <button
                  type="button"
                  onClick={() => void evmWallet.signSiweOwnership()}
                  className="trn-btn-subtle inline-flex h-8 items-center gap-1 px-3 text-xs font-semibold"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Test SIWE
                </button>
                <button
                  type="button"
                  onClick={evmWallet.disconnectEvmWallet}
                  className="trn-tag trn-tag-down h-8 cursor-pointer px-3 text-xs"
                >
                  Putus EVM
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={evmWallet.connectingEvm}
                onClick={() => void evmWallet.connectEvmWallet()}
                className="trn-btn-primary inline-flex h-8 items-center gap-1.5 px-3.5 text-xs"
              >
                <Wallet className="h-3.5 w-3.5" />
                {evmWallet.connectingEvm ? "Menghubungkan..." : "Connect MetaMask / Rabby"}
              </button>
            )}
          </div>
        </div>

        {/* Live Base / BSC / Ethereum Gas & Block Height Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {networks.length === 0 && evmLoading ? (
            <div className="trn-card col-span-3 py-4 text-center text-xs text-[var(--trn-ink-dim)]">
              Memuat gas price &amp; block height live dari Base, BSC, dan Ethereum RPC...
            </div>
          ) : (
            networks.map((n) => (
              <button
                key={n.chain}
                type="button"
                onClick={() => setEvmChain(n.chain)}
                className={`trn-card flex items-center justify-between p-3 text-left ${
                  evmChain === n.chain ? "border-[var(--trn-ink)]" : ""
                }`}
              >
                <div>
                  <div className="text-xs font-bold text-[var(--trn-ink)]">{n.name}</div>
                  <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                    Chain #{n.chainId} | Block #{n.blockNumber?.toLocaleString("en-US") ?? "N/A"}
                  </div>
                </div>
                <div className="trn-mono text-right">
                  <div className="text-xs font-bold text-[var(--trn-up)]">
                    {n.gasGwei !== null ? `${n.gasGwei} Gwei` : "N/A"}
                  </div>
                  <div className="text-[10px] text-[var(--trn-ink-dim)]">Live Gas</div>
                </div>
              </button>
            ))
          )}
        </div>
      </section>

      {/* Row 2: Live Cross-Chain Bridge Comparator + OpenChain Calldata Decoder */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <form onSubmit={handleFetchBridgeQuote} className="trn-panel p-4 space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              Cross-Chain Live Quote (deBridge DLN API)
            </h2>
            {debridgeAppUrl && (
              <a
                href={debridgeAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--trn-accent)] hover:underline"
              >
                Buka deBridge <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
            <label className="space-y-1 text-xs sm:col-span-4">
              <span className="text-[11px] text-[var(--trn-ink-muted)]">Dari Chain</span>
              <select
                value={srcChain}
                onChange={(e) => setSrcChain(e.target.value as SupportedWeb3Chain)}
                className="trn-input h-9 w-full px-2.5 text-xs"
              >
                <option value="solana">Solana (SOL)</option>
                <option value="base">Base (ETH)</option>
                <option value="bsc">BSC (BNB)</option>
                <option value="ethereum">Ethereum (ETH)</option>
              </select>
            </label>

            <div className="flex justify-center sm:col-span-1">
              <button
                type="button"
                aria-label="Tukar arah bridge"
                onClick={() => {
                  const prevSrc = srcChain;
                  setSrcChain(dstChain);
                  setDstChain(prevSrc);
                }}
                className="trn-btn-subtle grid h-9 w-9 place-items-center"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <label className="space-y-1 text-xs sm:col-span-4">
              <span className="text-[11px] text-[var(--trn-ink-muted)]">Ke Chain</span>
              <select
                value={dstChain}
                onChange={(e) => setDstChain(e.target.value as SupportedWeb3Chain)}
                className="trn-input h-9 w-full px-2.5 text-xs"
              >
                <option value="base">Base (ETH)</option>
                <option value="solana">Solana (SOL)</option>
                <option value="bsc">BSC (BNB)</option>
                <option value="ethereum">Ethereum (ETH)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs sm:col-span-3">
              <span className="text-[11px] text-[var(--trn-ink-muted)]">Jumlah</span>
              <input
                type="number"
                step={0.1}
                min={0.01}
                value={amountIn}
                onChange={(e) => setAmountIn(Math.max(0.001, Number(e.target.value) || 0))}
                className="trn-input trn-mono h-9 w-full px-2.5 text-xs"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={quoteBusy}
            className="trn-btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-xs disabled:opacity-40"
          >
            {quoteBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Ambil Quote Live deBridge DLN
          </button>

          {bridgeQuote && (
            <div className="trn-card grid grid-cols-2 gap-2.5 p-3 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[10px] text-[var(--trn-ink-dim)]">Est. Diterima</div>
                <div className="trn-mono font-bold text-[var(--trn-up)]">
                  {bridgeQuote.estimatedOutUi.toFixed(5)} {bridgeQuote.dstSymbol}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--trn-ink-dim)]">Nilai USD</div>
                <div className="trn-mono font-bold text-[var(--trn-ink)]">
                  {fmtCompactUsd(bridgeQuote.approximateUsdValue)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--trn-ink-dim)]">Protocol Fee</div>
                <div className="trn-mono text-[var(--trn-ink-muted)]">{bridgeQuote.fixedFeeUi}</div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--trn-ink-dim)]">Est. Kecepatan</div>
                <div className="trn-mono font-bold text-[var(--trn-ink)]">~{bridgeQuote.estimatedSeconds} dtk</div>
              </div>
            </div>
          )}
        </form>

        {/* OpenChain 4-Byte Calldata Security Decoder */}
        <form onSubmit={handleDecodeCalldata} className="trn-panel p-4 space-y-3 lg:col-span-5">
          <div>
            <h2 className="trn-display text-xs font-bold uppercase tracking-wider text-[var(--trn-ink)]">
              OpenChain 4-Byte EVM Calldata Decoder
            </h2>
            <p className="mt-0.5 text-[11px] text-[var(--trn-ink-muted)]">
              Periksa arti hex calldata EVM (mis. 0x095ea7b3 = approve) sebelum menyetujui transaksi di MetaMask/Rabby.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={hexInput}
              onChange={(e) => setHexInput(e.target.value)}
              placeholder="Tempel 0x calldata atau 4-byte selector..."
              className="trn-input trn-mono h-9 flex-1 px-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={decodeBusy}
              className="trn-btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs"
            >
              {decodeBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Decode
            </button>
          </div>
          {decodedResult && (
            <div className="trn-card p-3 text-xs space-y-1">
              <div className="trn-mono text-[10px] text-[var(--trn-ink-dim)]">
                Selector: {decodedResult.selector}
              </div>
              {decodedResult.matches.length === 0 ? (
                <div className="text-[var(--trn-warn)]">Tidak ditemukan signature terverifikasi untuk selector ini.</div>
              ) : (
                <ul className="trn-mono space-y-1 text-[11px] text-[var(--trn-ink)]">
                  {decodedResult.matches.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>
      </section>

      {/* Row 3: Live ERC-20 Balance & Spender Allowance Scanner + 1-Click Revoke(0) */}
      <section className="trn-panel overflow-hidden">
        <div className="trn-surface-bar flex flex-wrap items-center justify-between gap-2 border-b border-[var(--trn-border)] px-4 py-2.5">
          <div>
            <h2 className="trn-display text-xs font-bold text-[var(--trn-ink)]">
              ERC-20 Allowance Scanner &amp; 1-Klik Revoke(0) ({evmChain.toUpperCase()})
            </h2>
            <p className="text-[11px] text-[var(--trn-ink-muted)]">
              Membaca eth_call allowance nyata terhadap Permit2, 1inch, &amp; PancakeSwap.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={watchEvmAddr}
              onChange={(e) => setWatchEvmAddr(e.target.value)}
              placeholder={evmWallet.evmAddress ? `Aktif: ${shortAddr(evmWallet.evmAddress, 6, 4)}` : "Tempel alamat 0x watch-only..."}
              className="trn-input trn-mono h-8 w-64 px-2.5 text-xs"
            />
            <button
              type="button"
              onClick={() => void refetchEvm()}
              aria-label="Segarkan scan allowance EVM"
              className="trn-btn-subtle grid h-8 w-8 place-items-center"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${evmFetching ? "animate-spin text-[var(--trn-accent)]" : ""}`} />
            </button>
          </div>
        </div>

        {!activeEvmAddr ? (
          <div className="p-6 text-center text-xs text-[var(--trn-ink-dim)]">
            Hubungkan MetaMask/Rabby atau tempel alamat 0x di atas untuk memindai saldo native, saldo ERC-20, dan izin spender aktif.
          </div>
        ) : !walletData ? (
          <div className="p-6 text-center text-xs text-[var(--trn-ink-dim)]">
            Memindai eth_getBalance &amp; eth_call allowance pada jaringan {evmChain.toUpperCase()}...
          </div>
        ) : (
          <div className="space-y-3 p-4">
            <div className="trn-mono text-xs text-[var(--trn-ink)]">
              Saldo Native ({evmChain.toUpperCase()}):{" "}
              <strong>
                {walletData.nativeBalance.toFixed(5)} {walletData.nativeSymbol}
              </strong>
            </div>

            <div tabIndex={0} role="region" aria-label="Tabel ERC-20 allowance aktif" className="trn-scroll-x rounded-xl border border-[var(--trn-border)]">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="trn-surface-bar border-b border-[var(--trn-border)] text-[10px] uppercase text-[var(--trn-ink-dim)]">
                  <tr>
                    <th className="px-3 py-2">Token</th>
                    <th className="px-3 py-2 text-right">Saldo</th>
                    <th className="px-3 py-2">Spender / Router</th>
                    <th className="px-3 py-2">Status Allowance</th>
                    <th className="px-3 py-2 text-right">Aksi Keamanan</th>
                  </tr>
                </thead>
                <tbody className="trn-mono divide-y divide-[var(--trn-border)]">
                  {walletData.allowances.map((a) => {
                    const key = `${a.tokenAddress}-${a.spenderAddress}`;
                    return (
                      <tr key={key} className="hover:bg-[var(--trn-row-hover)]">
                        <td className="px-3 py-2 font-bold text-[var(--trn-ink)]">{a.tokenSymbol}</td>
                        <td className="px-3 py-2 text-right text-[var(--trn-ink)]">{a.balanceUi.toFixed(4)}</td>
                        <td className="px-3 py-2">
                          <div className="font-sans font-semibold text-[var(--trn-ink)]">{a.spenderName}</div>
                          <div className="text-[10px] text-[var(--trn-ink-dim)]">{shortAddr(a.spenderAddress, 6, 4)}</div>
                        </td>
                        <td className="px-3 py-2">
                          {a.isUnlimited ? (
                            <span className="trn-tag trn-tag-down">UNLIMITED RISK</span>
                          ) : a.hasActiveAllowance ? (
                            <span className="trn-tag trn-tag-warn">ACTIVE</span>
                          ) : (
                            <span className="trn-tag trn-tag-up">CLEAN (0)</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            disabled={!a.hasActiveAllowance || !evmWallet.evmAddress || revokingKey === key}
                            onClick={() => void handleRevoke(a)}
                            className="trn-tag trn-tag-down cursor-pointer px-2.5 py-1 disabled:opacity-35"
                          >
                            {revokingKey === key ? "..." : "Revoke(0)"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
