/**
 * Hardened Web3 / Solana Pump.fun / Multi-Chain Market & Anti-Rug Adapter (Server-only).
 *
 * Security & Resilience:
 * - Strict HTTPS host allowlist + `redirect: "error"` (anti-SSRF).
 * - Valkey/Memory SWR cache (`getOrLoad`) to respect free API limits & keep VPS 2 vCPU light.
 * - 3-state Circuit Breaker (`getCircuitBreaker`) so upstream Web3 slowdowns never hang Finance OS.
 * - 100% NON-CUSTODIAL: Zero private keys or seed phrases ever enter this runtime.
 *   Swap endpoint ONLY builds unsigned Jupiter transactions for user wallet approval (Phantom/Solflare).
 */
import { getCircuitBreaker } from "./circuit-breaker.server";
import {
  evaluateMemecoinAntiRug,
  type MemecoinAntiRugVerdict,
  type MemecoinSecurityTelemetry,
} from "./owner-finance-math";
import { getOrLoad } from "./server-cache.server";

export type SupportedWeb3Chain = "solana" | "base" | "bsc" | "ethereum";

export const ALLOWED_WEB3_HOSTS = new Set([
  "api.dexscreener.com",
  "api.geckoterminal.com",
  "api.rugcheck.xyz",
  "api.gopluslabs.io",
  "lite-api.jup.ag",
  "api.jup.ag",
  "quote-api.jup.ag",
  "api.hyperliquid.xyz",
  "bundles.jito.wtf",
  "mainnet.block-engine.jito.wtf",
  "tokyo.mainnet.block-engine.jito.wtf",
  "amsterdam.mainnet.block-engine.jito.wtf",
  "ny.mainnet.block-engine.jito.wtf",
  "yields.llama.fi",
  "pumpportal.fun",
  "dln.debridge.finance",
  "api.openchain.xyz",
  "api.mainnet-beta.solana.com",
  "solana-rpc.publicnode.com",
  "mainnet.helius-rpc.com",
  "mainnet.base.org",
  "bsc-dataseed.binance.org",
  "bsc-rpc.publicnode.com",
  "ethereum-rpc.publicnode.com",
]);

const SOLANA_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,48}$/;
const EVM_ADDR_RE = /^0x[a-fA-F0-9]{40}$/;

export const SOL_NATIVE_MINT = "So11111111111111111111111111111111111111112";

export function isValidTokenAddress(chain: SupportedWeb3Chain, address: string): boolean {
  const clean = address.trim();
  if (chain === "solana") return SOLANA_ADDR_RE.test(clean);
  return EVM_ADDR_RE.test(clean);
}

export function assertAllowedWeb3Url(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("WEB3_HTTPS_ONLY");
  }
  if (!ALLOWED_WEB3_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`WEB3_HOST_NOT_ALLOWED:${parsed.hostname}`);
  }
  return parsed;
}

async function fetchAllowlistedJson<T>(
  circuitName: string,
  rawUrl: string,
  init?: RequestInit,
  timeoutMs = 7_500,
): Promise<T | null> {
  const parsed = assertAllowedWeb3Url(rawUrl);
  const cb = getCircuitBreaker(`web3:${circuitName}`, {
    failureThreshold: 4,
    openDurationMs: 25_000,
  });

  try {
    return await cb.execute(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(parsed.toString(), {
          ...init,
          redirect: "error",
          signal: controller.signal,
          headers: {
            Accept: "application/json",
            "User-Agent": "EbrystoreOwnerFinanceOS/1.0",
            ...(init?.headers ?? {}),
          },
        });
        if (!res.ok) {
          throw new Error(`HTTP_${res.status}`);
        }
        return (await res.json()) as T;
      } finally {
        clearTimeout(timer);
      }
    }, timeoutMs + 500);
  } catch {
    return null;
  }
}

export type PulseStage = "new_pairs" | "final_stretch" | "migrated";

export type PulseTokenRow = {
  chain: SupportedWeb3Chain;
  tokenAddress: string;
  pairAddress: string | null;
  symbol: string;
  name: string;
  imageUrl: string | null;
  dexId: string;
  stage: PulseStage;
  bondingCurvePct: number | null;
  priceUsd: number;
  marketCapUsd: number;
  fdvUsd: number;
  liquidityUsd: number;
  volume5mUsd: number;
  volume1hUsd: number;
  volume24hUsd: number;
  priceChange5mPct: number;
  priceChange1hPct: number;
  buys5m: number;
  sells5m: number;
  buys1h: number;
  sells1h: number;
  pairCreatedAtMs: number | null;
  ageMinutes: number | null;
  dexUrl: string;
  safety: MemecoinAntiRugVerdict | null;
  telemetry: MemecoinSecurityTelemetry | null;
};

export type OhlcvCandle = {
  ts: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
};

export type TokenInspectionReport = {
  token: PulseTokenRow;
  telemetry: MemecoinSecurityTelemetry;
  antiRug: MemecoinAntiRugVerdict;
  candles: OhlcvCandle[];
  sources: {
    dexScreener: boolean;
    rugCheck: boolean;
    goPlus: boolean;
    geckoOhlcv: boolean;
  };
  fetchedAt: string;
};

function mapGeckoNetwork(chain: SupportedWeb3Chain): string {
  if (chain === "solana") return "solana";
  if (chain === "base") return "base";
  if (chain === "bsc") return "bsc";
  return "eth";
}

function mapGoPlusChainId(chain: SupportedWeb3Chain): string {
  if (chain === "base") return "8453";
  if (chain === "bsc") return "56";
  if (chain === "ethereum") return "1";
  return "solana";
}

function classifyPulseStage(dexId: string, mcapUsd: number, liqUsd: number, ageMinutes: number | null): {
  stage: PulseStage;
  bondingCurvePct: number | null;
} {
  const lowerDex = dexId.toLowerCase();
  const isPumpBonding = lowerDex === "pumpfun" || lowerDex.includes("pump.fun");
  if (isPumpBonding) {
    // Pump.fun graduation threshold hovers around ~$69K-$75K MCap
    const curvePct = Math.min(99, Math.max(2, Math.round((mcapUsd / 69_000) * 100)));
    return {
      stage: curvePct >= 75 ? "final_stretch" : "new_pairs",
      bondingCurvePct: curvePct,
    };
  }
  const isGraduatedDex =
    lowerDex.includes("pumpswap") ||
    lowerDex.includes("raydium") ||
    lowerDex.includes("meteora") ||
    lowerDex.includes("orca") ||
    lowerDex.includes("uniswap") ||
    lowerDex.includes("aerodrome") ||
    lowerDex.includes("pancake");

  if (isGraduatedDex && liqUsd >= 12_000) {
    if (ageMinutes !== null && ageMinutes <= 45 && mcapUsd < 120_000) {
      return { stage: "new_pairs", bondingCurvePct: 100 };
    }
    return { stage: "migrated", bondingCurvePct: 100 };
  }
  if (mcapUsd >= 45_000 && mcapUsd < 85_000) {
    return { stage: "final_stretch", bondingCurvePct: Math.min(99, Math.round((mcapUsd / 75_000) * 100)) };
  }
  return { stage: ageMinutes !== null && ageMinutes > 180 ? "migrated" : "new_pairs", bondingCurvePct: null };
}

function safeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function parseDexPairToPulseRow(chain: SupportedWeb3Chain, p: Record<string, any>): PulseTokenRow | null {
  const tokenAddress = String(p?.baseToken?.address ?? "").trim();
  if (!tokenAddress) return null;
  const dexId = String(p?.dexId ?? "dex");
  const priceUsd = Number(p?.priceUsd ?? 0) || 0;
  const marketCapUsd = Number(p?.marketCap ?? p?.fdv ?? 0) || 0;
  const fdvUsd = Number(p?.fdv ?? marketCapUsd) || 0;
  const liquidityUsd = Number(p?.liquidity?.usd ?? 0) || 0;
  const pairCreatedAtMs = typeof p?.pairCreatedAt === "number" ? p.pairCreatedAt : null;
  const ageMinutes =
    pairCreatedAtMs !== null ? Math.max(0, Math.round((Date.now() - pairCreatedAtMs) / 60_000)) : null;

  const { stage, bondingCurvePct } = classifyPulseStage(dexId, marketCapUsd, liquidityUsd, ageMinutes);

  return {
    chain,
    tokenAddress,
    pairAddress: typeof p?.pairAddress === "string" ? p.pairAddress : null,
    symbol: String(p?.baseToken?.symbol ?? "TOKEN").slice(0, 24),
    name: String(p?.baseToken?.name ?? "Unknown Token").slice(0, 80),
    imageUrl: safeImageUrl(p?.info?.imageUrl),
    dexId,
    stage,
    bondingCurvePct,
    priceUsd,
    marketCapUsd,
    fdvUsd,
    liquidityUsd,
    volume5mUsd: Number(p?.volume?.m5 ?? 0) || 0,
    volume1hUsd: Number(p?.volume?.h1 ?? 0) || 0,
    volume24hUsd: Number(p?.volume?.h24 ?? 0) || 0,
    priceChange5mPct: Number(p?.priceChange?.m5 ?? 0) || 0,
    priceChange1hPct: Number(p?.priceChange?.h1 ?? 0) || 0,
    buys5m: Number(p?.txns?.m5?.buys ?? 0) || 0,
    sells5m: Number(p?.txns?.m5?.sells ?? 0) || 0,
    buys1h: Number(p?.txns?.h1?.buys ?? 0) || 0,
    sells1h: Number(p?.txns?.h1?.sells ?? 0) || 0,
    pairCreatedAtMs,
    ageMinutes,
    dexUrl:
      typeof p?.url === "string" && p.url.startsWith("https://dexscreener.com/")
        ? p.url
        : `https://dexscreener.com/${chain}/${encodeURIComponent(tokenAddress)}`,
    safety: null,
    telemetry: null,
  };
}

/**
 * Fetch live 3-column Pulse feed (New Pairs | Final Stretch | Migrated) combining
 * GeckoTerminal new/trending pools + DexScreener live telemetry. Cached 15s in Valkey/memory.
 */
export async function fetchMemecoinPulseBoard(chain: SupportedWeb3Chain): Promise<{
  chain: SupportedWeb3Chain;
  newPairs: PulseTokenRow[];
  finalStretch: PulseTokenRow[];
  migrated: PulseTokenRow[];
  totalScanned: number;
  fetchedAt: string;
}> {
  const loader = async () => {
    const net = mapGeckoNetwork(chain);
    const [geckoNew, geckoTrend, dexProfiles] = await Promise.all([
      fetchAllowlistedJson<{ data?: Array<Record<string, any>> }>(
        "geckoterminal",
        `https://api.geckoterminal.com/api/v2/networks/${net}/new_pools?page=1`,
      ),
      fetchAllowlistedJson<{ data?: Array<Record<string, any>> }>(
        "geckoterminal",
        `https://api.geckoterminal.com/api/v2/networks/${net}/trending_pools?page=1`,
      ),
      fetchAllowlistedJson<Array<Record<string, any>>>(
        "dexscreener",
        "https://api.dexscreener.com/token-profiles/latest/v1",
      ),
    ]);

    const candidateAddresses = new Set<string>();

    // Collect base token addresses from GeckoTerminal pools
    for (const pool of [...(geckoNew?.data ?? []), ...(geckoTrend?.data ?? [])]) {
      const relId = String(pool?.relationships?.base_token?.data?.id ?? "");
      const addr = relId.includes("_") ? relId.split("_").slice(1).join("_") : "";
      if (addr && isValidTokenAddress(chain, addr)) {
        candidateAddresses.add(addr);
      }
      if (candidateAddresses.size >= 28) break;
    }

    // Add latest DexScreener profiles for selected chain
    if (Array.isArray(dexProfiles)) {
      for (const prof of dexProfiles) {
        if (String(prof?.chainId ?? "").toLowerCase() !== chain) continue;
        const addr = String(prof?.tokenAddress ?? "").trim();
        if (addr && isValidTokenAddress(chain, addr)) {
          candidateAddresses.add(addr);
        }
        if (candidateAddresses.size >= 30) break;
      }
    }

    const rowsByToken = new Map<string, PulseTokenRow>();
    const addrList = Array.from(candidateAddresses).slice(0, 30);

    if (addrList.length > 0) {
      const dexBatch = await fetchAllowlistedJson<{ pairs?: Array<Record<string, any>> }>(
        "dexscreener",
        `https://api.dexscreener.com/latest/dex/tokens/${addrList.join(",")}`,
      );
      for (const pair of dexBatch?.pairs ?? []) {
        if (String(pair?.chainId ?? "").toLowerCase() !== chain) continue;
        const parsed = parseDexPairToPulseRow(chain, pair);
        if (!parsed) continue;
        const prev = rowsByToken.get(parsed.tokenAddress);
        if (!prev || parsed.liquidityUsd > prev.liquidityUsd) {
          rowsByToken.set(parsed.tokenAddress, parsed);
        }
      }
    }

    const allRows = Array.from(rowsByToken.values());
    const newPairs = allRows
      .filter((r) => r.stage === "new_pairs")
      .sort((a, b) => (a.ageMinutes ?? 99999) - (b.ageMinutes ?? 99999))
      .slice(0, 12);
    const finalStretch = allRows
      .filter((r) => r.stage === "final_stretch")
      .sort((a, b) => (b.bondingCurvePct ?? 0) - (a.bondingCurvePct ?? 0))
      .slice(0, 12);
    const migrated = allRows
      .filter((r) => r.stage === "migrated")
      .sort((a, b) => b.volume1hUsd - a.volume1hUsd)
      .slice(0, 12);

    return {
      chain,
      newPairs,
      finalStretch,
      migrated,
      totalScanned: allRows.length,
      fetchedAt: new Date().toISOString(),
    };
  };

  if (process.env.VITEST) return loader();
  return getOrLoad("owner-finance:pulse", chain, 15_000, loader);
}

/**
 * Full on-chain token security & market forensic audit (DexScreener + RugCheck + GoPlus + GeckoTerminal OHLCV).
 * Cached 30s per token unless `forceFresh` is requested.
 */
export async function inspectMemecoinOnChain(
  chain: SupportedWeb3Chain,
  tokenAddress: string,
  forceFresh = false,
): Promise<TokenInspectionReport | null> {
  const cleanAddr = tokenAddress.trim();
  if (!isValidTokenAddress(chain, cleanAddr)) {
    throw new Error("INVALID_TOKEN_ADDRESS");
  }

  const loader = async (): Promise<TokenInspectionReport | null> => {
    const goPlusUrl =
      chain === "solana"
        ? `https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${encodeURIComponent(cleanAddr)}`
        : `https://api.gopluslabs.io/api/v1/token_security/${mapGoPlusChainId(chain)}?contract_addresses=${encodeURIComponent(cleanAddr)}`;

    const [dexData, rugData, goPlusData] = await Promise.all([
      fetchAllowlistedJson<{ pairs?: Array<Record<string, any>> }>(
        "dexscreener",
        `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(cleanAddr)}`,
      ),
      chain === "solana"
        ? fetchAllowlistedJson<Record<string, any>>(
            "rugcheck",
            `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(cleanAddr)}/report`,
          )
        : Promise.resolve(null),
      fetchAllowlistedJson<{ result?: Record<string, Record<string, any>> }>("goplus", goPlusUrl),
    ]);

    const chainPairs = (dexData?.pairs ?? []).filter(
      (p) => String(p?.chainId ?? "").toLowerCase() === chain,
    );
    const bestPair = chainPairs.sort(
      (a, b) => (Number(b?.liquidity?.usd ?? 0) || 0) - (Number(a?.liquidity?.usd ?? 0) || 0),
    )[0];

    const token: PulseTokenRow = bestPair
      ? (parseDexPairToPulseRow(chain, bestPair) as PulseTokenRow)
      : {
          chain,
          tokenAddress: cleanAddr,
          pairAddress: null,
          symbol: String(rugData?.tokenMeta?.symbol ?? "TOKEN").slice(0, 24),
          name: String(rugData?.tokenMeta?.name ?? "Token On-Chain").slice(0, 80),
          imageUrl: null,
          dexId: "unknown",
          stage: "new_pairs",
          bondingCurvePct: null,
          priceUsd: 0,
          marketCapUsd: 0,
          fdvUsd: 0,
          liquidityUsd: 0,
          volume5mUsd: 0,
          volume1hUsd: 0,
          volume24hUsd: 0,
          priceChange5mPct: 0,
          priceChange1hPct: 0,
          buys5m: 0,
          sells5m: 0,
          buys1h: 0,
          sells1h: 0,
          pairCreatedAtMs: null,
          ageMinutes: null,
          dexUrl: `https://dexscreener.com/${chain}/${encodeURIComponent(cleanAddr)}`,
          safety: null,
          telemetry: null,
        };

    // Parse RugCheck (Solana) + GoPlus (Multi-chain) defensively (fail-safe: pick stricter flag)
    const gpEntry =
      goPlusData?.result?.[cleanAddr] ?? goPlusData?.result?.[cleanAddr.toLowerCase()] ?? null;

    let isHoneypot = gpEntry?.is_honeypot === "1" || gpEntry?.cannot_sell_all === "1";
    let mintAuthorityActive =
      gpEntry?.mintable?.status === "1" || gpEntry?.is_mintable === "1" || false;
    let freezeAuthorityActive =
      gpEntry?.freezable?.status === "1" || gpEntry?.transfer_pausable === "1" || false;
    const buyTaxPct = Number(gpEntry?.buy_tax ?? 0) * (Number(gpEntry?.buy_tax ?? 0) <= 1 ? 100 : 1);
    const sellTaxPct =
      Number(gpEntry?.sell_tax ?? 0) * (Number(gpEntry?.sell_tax ?? 0) <= 1 ? 100 : 1);
    let lpBurnedOrLockedPct = 0;
    let top10HolderPct = 0;
    let devHoldingPct = 0;
    let bundlerPct = 0;
    let insiderPct = 0;
    const hasHiddenOwnerOrProxy =
      gpEntry?.hidden_owner === "1" ||
      gpEntry?.is_proxy === "1" ||
      gpEntry?.is_blacklisted === "1" ||
      gpEntry?.selfdestruct === "1";

    if (rugData) {
      if (rugData.token?.mintAuthority) mintAuthorityActive = true;
      if (rugData.token?.freezeAuthority) freezeAuthorityActive = true;

      const risks = Array.isArray(rugData.risks) ? (rugData.risks as Array<{ name?: string; level?: string }>) : [];
      if (risks.some((r) => /honeypot|freeze|mutable.*danger/i.test(String(r.name ?? "")) && r.level === "danger")) {
        if (risks.some((r) => /honeypot/i.test(String(r.name ?? "")))) isHoneypot = true;
      }

      if (Array.isArray(rugData.markets) && rugData.markets.length > 0) {
        const lpPct = Number(rugData.markets[0]?.lp?.lpLockedPct ?? 0);
        if (Number.isFinite(lpPct)) lpBurnedOrLockedPct = Math.max(lpBurnedOrLockedPct, lpPct);
      }

      if (Array.isArray(rugData.topHolders)) {
        const nonInsiderTop = (rugData.topHolders as Array<{ pct?: number; insider?: boolean; address?: string }>)
          .slice(0, 10);
        top10HolderPct = Number(
          nonInsiderTop.reduce((acc, h) => acc + (Number(h.pct ?? 0) || 0), 0).toFixed(2),
        );
        insiderPct = Number(
          (rugData.topHolders as Array<{ pct?: number; insider?: boolean }>)
            .filter((h) => h.insider)
            .reduce((acc, h) => acc + (Number(h.pct ?? 0) || 0), 0)
            .toFixed(2),
        );
        if (rugData.creator) {
          const creatorRow = (rugData.topHolders as Array<{ pct?: number; address?: string }>).find(
            (h) => h.address === rugData.creator,
          );
          devHoldingPct = Number((Number(creatorRow?.pct ?? 0) || 0).toFixed(2));
        }
      }

      if (Number.isFinite(Number(rugData.graphInsidersDetected))) {
        bundlerPct = Math.min(100, Math.max(bundlerPct, insiderPct));
      }
    }

    if (gpEntry && Array.isArray(gpEntry.holders) && top10HolderPct === 0) {
      top10HolderPct = Number(
        (gpEntry.holders as Array<{ percent?: string | number }>)
          .slice(0, 10)
          .reduce((acc, h) => acc + (Number(h.percent ?? 0) * 100 || 0), 0)
          .toFixed(2),
      );
    }
    if (gpEntry && gpEntry.creator_percent && devHoldingPct === 0) {
      devHoldingPct = Number((Number(gpEntry.creator_percent) * 100 || 0).toFixed(2));
    }
    if (gpEntry && Array.isArray(gpEntry.lp_holders) && lpBurnedOrLockedPct === 0) {
      lpBurnedOrLockedPct = Number(
        (gpEntry.lp_holders as Array<{ is_locked?: number; percent?: string | number }>)
          .filter((h) => h.is_locked === 1)
          .reduce((acc, h) => acc + (Number(h.percent ?? 0) * 100 || 0), 0)
          .toFixed(1),
      );
    }

    const telemetry: MemecoinSecurityTelemetry = {
      isHoneypot,
      mintAuthorityActive,
      freezeAuthorityActive,
      buyTaxPct: Number(buyTaxPct.toFixed(1)),
      sellTaxPct: Number(sellTaxPct.toFixed(1)),
      lpBurnedOrLockedPct: Math.min(100, Math.max(0, lpBurnedOrLockedPct)),
      top10HolderPct: Math.min(100, Math.max(0, top10HolderPct)),
      devHoldingPct: Math.min(100, Math.max(0, devHoldingPct)),
      bundlerPct: Math.min(100, Math.max(0, bundlerPct)),
      insiderPct: Math.min(100, Math.max(0, insiderPct)),
      liquidityUsd: token.liquidityUsd,
      hasHiddenOwnerOrProxy,
    };

    const antiRug = evaluateMemecoinAntiRug(telemetry);
    token.safety = antiRug;
    token.telemetry = telemetry;

    // Fetch OHLCV 5-minute candles from GeckoTerminal when pairAddress is available
    let candles: OhlcvCandle[] = [];
    if (token.pairAddress) {
      const ohlcv = await fetchAllowlistedJson<{
        data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
      }>(
        "geckoterminal",
        `https://api.geckoterminal.com/api/v2/networks/${mapGeckoNetwork(chain)}/pools/${encodeURIComponent(token.pairAddress)}/ohlcv/minute?aggregate=5&limit=36`,
      );
      const list = ohlcv?.data?.attributes?.ohlcv_list ?? [];
      candles = list
        .slice()
        .reverse()
        .map(([ts, o, h, l, c, v]) => {
          const d = new Date(ts * 1000);
          const hh = String(d.getHours()).padStart(2, "0");
          const mm = String(d.getMinutes()).padStart(2, "0");
          return {
            ts,
            label: `${hh}:${mm}`,
            open: Number(o),
            high: Number(h),
            low: Number(l),
            close: Number(c),
            volumeUsd: Number(v),
          };
        });
    }

    return {
      token,
      telemetry,
      antiRug,
      candles,
      sources: {
        dexScreener: Boolean(bestPair),
        rugCheck: Boolean(rugData),
        goPlus: Boolean(gpEntry),
        geckoOhlcv: candles.length > 0,
      },
      fetchedAt: new Date().toISOString(),
    };
  };

  if (forceFresh || process.env.VITEST) return loader();
  return getOrLoad("owner-finance:inspect", `${chain}:${cleanAddr}`, 30_000, loader);
}

/**
 * Build a Non-Custodial Jupiter Quote + Optional Unsigned Swap Transaction for Solana.
 * ZERO private keys ever enter this function — the user signs directly in Phantom / Solflare.
 */
export async function buildJupiterNonCustodialQuote(params: {
  inputMint: string;
  outputMint: string;
  amountLamports: number;
  slippageBps: number;
  userPublicKey?: string;
}): Promise<{
  ok: true;
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: number;
  routeLabels: string[];
  swapTransactionBase64: string | null;
} | { ok: false; error: string }> {
  if (!isValidTokenAddress("solana", params.inputMint) || !isValidTokenAddress("solana", params.outputMint)) {
    return { ok: false, error: "Alamat mint Solana tidak valid." };
  }
  const safeSlippage = Math.min(1500, Math.max(10, Math.round(params.slippageBps)));
  const safeAmount = Math.max(100_000, Math.round(params.amountLamports));

  const jupKey = process.env["JUPITER_API_KEY"]?.trim();
  const baseHost = jupKey ? "https://api.jup.ag" : "https://lite-api.jup.ag";
  const headers: Record<string, string> = jupKey ? { "x-api-key": jupKey } : {};

  const quoteUrl = `${baseHost}/swap/v1/quote?inputMint=${encodeURIComponent(params.inputMint)}&outputMint=${encodeURIComponent(params.outputMint)}&amount=${safeAmount}&slippageBps=${safeSlippage}`;
  const quote = await fetchAllowlistedJson<Record<string, any>>("jupiter", quoteUrl, { headers }, 8_000);
  if (!quote || !quote.outAmount) {
    return { ok: false, error: "Jupiter tidak menemukan rute likuiditas aktif untuk token ini." };
  }

  const routeLabels = Array.isArray(quote.routePlan)
    ? (quote.routePlan as Array<{ swapInfo?: { label?: string } }>)
        .map((r) => String(r?.swapInfo?.label ?? "").trim())
        .filter(Boolean)
    : [];

  let swapTransactionBase64: string | null = null;
  if (params.userPublicKey && isValidTokenAddress("solana", params.userPublicKey)) {
    const swapRes = await fetchAllowlistedJson<{ swapTransaction?: string }>(
      "jupiter",
      `${baseHost}/swap/v1/swap`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey: params.userPublicKey,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: "auto",
        }),
      },
      9_000,
    );
    swapTransactionBase64 = typeof swapRes?.swapTransaction === "string" ? swapRes.swapTransaction : null;
  }

  return {
    ok: true,
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    inAmount: String(quote.inAmount ?? safeAmount),
    outAmount: String(quote.outAmount),
    priceImpactPct: Number(quote.priceImpactPct ?? 0) || 0,
    routeLabels,
    swapTransactionBase64,
  };
}

/** Read public Watch-Only Solana/EVM native balance (read-only, zero private keys). */
export async function fetchWatchOnlyNativeBalance(
  chain: SupportedWeb3Chain,
  publicAddress: string,
): Promise<{ nativeBalance: number; symbol: string } | null> {
  if (!isValidTokenAddress(chain, publicAddress)) return null;

  if (chain === "solana") {
    const rpcUrl = process.env["HELIUS_RPC_URL"]?.trim().startsWith("https://mainnet.helius-rpc.com/")
      ? process.env["HELIUS_RPC_URL"].trim()
      : "https://api.mainnet-beta.solana.com";
    const res = await fetchAllowlistedJson<{ result?: { value?: number } }>(
      "solana-rpc",
      rpcUrl,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [publicAddress] }),
      },
      6_000,
    );
    const lamports = Number(res?.result?.value ?? NaN);
    if (!Number.isFinite(lamports)) return null;
    return { nativeBalance: Number((lamports / 1e9).toFixed(6)), symbol: "SOL" };
  }

  const evmRpc =
    chain === "base"
      ? "https://mainnet.base.org"
      : chain === "bsc"
        ? "https://bsc-dataseed.binance.org"
        : null;
  if (!evmRpc) return null;
  const res = await fetchAllowlistedJson<{ result?: string }>(
    `evm-rpc-${chain}`,
    evmRpc,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [publicAddress, "latest"] }),
    },
    6_000,
  );
  if (typeof res?.result !== "string" || !res.result.startsWith("0x")) return null;
  const wei = Number(BigInt(res.result)) / 1e18;
  return { nativeBalance: Number(wei.toFixed(6)), symbol: chain === "bsc" ? "BNB" : "ETH" };
}
