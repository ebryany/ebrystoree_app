/**
 * Live Multi-Provider On-Chain & Perpetuals Market APIs for TRENCES Terminal (Server-only).
 *
 * Verified Zero-Key Live Endpoints (all strict HTTPS allowlist, `redirect: "error"`, SWR cached, Circuit Breaker):
 * 1. Hyperliquid Info API (`api.hyperliquid.xyz/info`) -> 235 live Perpetuals, L2 Orderbook, Candles, Mid Prices
 * 2. Jito Bundles API (`bundles.jito.wtf/api/v1/bundles/tip_floor`) -> Real-time Jito MEV tip floor percentiles
 * 3. Jupiter Price v3 (`lite-api.jup.ag/price/v3`) -> Live SOL & SPL token mark-to-market USD prices
 * 4. GeckoTerminal v2 (`api.geckoterminal.com/api/v2`) -> Trending pools, New pools, Live Pool Swap Tape, OHLCV
 * 5. DexScreener (`api.dexscreener.com`) -> Top Boosts, Orders (DEX Paid verification), Live Search
 * 6. RugCheck v1 (`api.rugcheck.xyz/v1`) -> Full token report (Top Holders, Creator, Markets, Risks), New Tokens, Verified
 * 7. DeFiLlama Yields (`yields.llama.fi/pools`) -> Live Staking / Liquid Staking / Lending APY & TVL
 * 8. Solana Mainnet RPC (`api.mainnet-beta.solana.com`) -> Live Slot, Priority Fees, Wallet Recent Signatures
 */
import { getCircuitBreaker } from "./circuit-breaker.server";
import {
  assertAllowedWeb3Url,
  isValidTokenAddress,
  SOL_NATIVE_MINT,
  type SupportedWeb3Chain,
} from "./owner-finance-web3.server";
import { getOrLoad } from "./server-cache.server";

async function fetchLiveJson<T>(
  circuitName: string,
  rawUrl: string,
  init?: RequestInit,
  timeoutMs = 7_500,
): Promise<T | null> {
  const parsed = assertAllowedWeb3Url(rawUrl);
  const cb = getCircuitBreaker(`trences:${circuitName}`, {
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
            "User-Agent": "EbrystoreTrencesTerminal/2.0",
            ...(init?.headers ?? {}),
          },
        });
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        return (await res.json()) as T;
      } finally {
        clearTimeout(timer);
      }
    }, timeoutMs + 500);
  } catch {
    return null;
  }
}

function mapGeckoNet(chain: SupportedWeb3Chain): string {
  if (chain === "base") return "base";
  if (chain === "bsc") return "bsc";
  if (chain === "ethereum") return "eth";
  return "solana";
}

function safeHttps(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/* ========================= 1. LIVE BOTTOM BAR TELEMETRY ========================= */

export type TrencesMarketTicker = {
  solUsd: number;
  btcUsd: number;
  ethUsd: number;
  jitoTipP50Sol: number | null;
  jitoTipP75Sol: number | null;
  jitoTipP95Sol: number | null;
  solanaPriorityMicroLamports: number | null;
  solanaSlot: number | null;
  updatedAt: string;
};

export async function fetchTrencesMarketTicker(): Promise<TrencesMarketTicker> {
  return getOrLoad<TrencesMarketTicker>(
    "trences:ticker",
    "v1",
    15_000,
    async () => {
      const solRpc = process.env["HELIUS_RPC_URL"]?.trim().startsWith("https://mainnet.helius-rpc.com/")
        ? process.env["HELIUS_RPC_URL"].trim()
        : "https://api.mainnet-beta.solana.com";

      const [mids, jupSol, jito, solFee] = await Promise.all([
        fetchLiveJson<Record<string, string>>(
          "hyperliquid-mids",
          "https://api.hyperliquid.xyz/info",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: "allMids" }),
          },
          5_000,
        ),
        fetchLiveJson<Record<string, { usdPrice?: number }>>(
          "jup-price",
          `https://lite-api.jup.ag/price/v3?ids=${SOL_NATIVE_MINT}`,
          undefined,
          5_000,
        ),
        fetchLiveJson<Array<Record<string, any>>>(
          "jito-tip",
          "https://bundles.jito.wtf/api/v1/bundles/tip_floor",
          undefined,
          5_000,
        ),
        fetchLiveJson<{ result?: Array<{ prioritizationFee?: number; slot?: number }> }>(
          "solana-fees",
          solRpc,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "getRecentPrioritizationFees",
              params: [],
            }),
          },
          5_000,
        ),
      ]);

      const solUsd =
        Number(jupSol?.[SOL_NATIVE_MINT]?.usdPrice ?? 0) ||
        Number(mids?.["SOL"] ?? 0) ||
        0;
      const btcUsd = Number(mids?.["BTC"] ?? 0) || 0;
      const ethUsd = Number(mids?.["ETH"] ?? 0) || 0;

      const tipRow = Array.isArray(jito) ? jito[0] : null;
      const feeRows = Array.isArray(solFee?.result) ? solFee.result : [];
      const nonZeroFees = feeRows
        .map((r) => Number(r.prioritizationFee ?? 0))
        .filter((v) => Number.isFinite(v) && v > 0)
        .sort((a, b) => a - b);
      const medianFee =
        nonZeroFees.length > 0
          ? nonZeroFees[Math.floor(nonZeroFees.length / 2)]
          : feeRows.length > 0
            ? 0
            : null;
      const maxSlot = feeRows.reduce((m, r) => Math.max(m, Number(r.slot ?? 0)), 0) || null;

      return {
        solUsd,
        btcUsd,
        ethUsd,
        jitoTipP50Sol: tipRow ? Number(tipRow.landed_tips_50th_percentile ?? 0) : null,
        jitoTipP75Sol: tipRow ? Number(tipRow.landed_tips_75th_percentile ?? 0) : null,
        jitoTipP95Sol: tipRow ? Number(tipRow.landed_tips_95th_percentile ?? 0) : null,
        solanaPriorityMicroLamports: medianFee,
        solanaSlot: maxSlot,
        updatedAt: new Date().toISOString(),
      };
    },
    { staleTtlMs: 90_000, sharedL2: false },
  );
}

/** Live USD mark-to-market price batch for Solana mints via Jupiter Price v3. */
export async function fetchLiveJupiterPricesUsd(mints: string[]): Promise<Record<string, number>> {
  const unique = Array.from(
    new Set(mints.map((m) => m.trim()).filter((m) => isValidTokenAddress("solana", m))),
  ).slice(0, 40);
  if (unique.length === 0) return {};

  const data = await fetchLiveJson<Record<string, { usdPrice?: number }>>(
    "jup-price-batch",
    `https://lite-api.jup.ag/price/v3?ids=${encodeURIComponent(unique.join(","))}`,
    undefined,
    6_000,
  );
  const out: Record<string, number> = {};
  if (data && typeof data === "object") {
    for (const [mint, row] of Object.entries(data)) {
      const p = Number(row?.usdPrice ?? 0);
      if (Number.isFinite(p) && p > 0) out[mint] = p;
    }
  }
  return out;
}

/* ========================= 2. DISCOVER SCREENER API ========================= */

export type DiscoverPoolRow = {
  chain: SupportedWeb3Chain;
  tokenAddress: string;
  poolAddress: string;
  symbol: string;
  name: string;
  dexId: string;
  imageUrl: string | null;
  priceUsd: number;
  marketCapUsd: number;
  liquidityUsd: number;
  volume5mUsd: number;
  volume1hUsd: number;
  volume24hUsd: number;
  change5mPct: number;
  change1hPct: number;
  change24hPct: number;
  buys1h: number;
  sells1h: number;
  ageMinutes: number | null;
  source: "trending" | "new_pools" | "boosted" | "search";
  boostAmount?: number;
};

function parseGeckoPool(
  chain: SupportedWeb3Chain,
  item: Record<string, any>,
  source: DiscoverPoolRow["source"],
): DiscoverPoolRow | null {
  const attr = item?.attributes ?? {};
  const poolAddress = String(attr.address ?? "").trim();
  const baseId = String(item?.relationships?.base_token?.data?.id ?? "");
  const tokenAddress = baseId.includes("_") ? baseId.slice(baseId.indexOf("_") + 1) : poolAddress;
  if (!tokenAddress || !poolAddress) return null;

  const rawName = String(attr.name ?? "TOKEN / SOL");
  const symbol = rawName.split("/")[0]?.trim().slice(0, 24) || "TOKEN";
  const dexId = String(item?.relationships?.dex?.data?.id ?? "dex");
  const createdMs = attr.pool_created_at ? Date.parse(String(attr.pool_created_at)) : NaN;
  const ageMinutes = Number.isFinite(createdMs)
    ? Math.max(0, Math.round((Date.now() - createdMs) / 60_000))
    : null;

  return {
    chain,
    tokenAddress,
    poolAddress,
    symbol,
    name: rawName.slice(0, 64),
    dexId,
    imageUrl: null,
    priceUsd: Number(attr.base_token_price_usd ?? 0) || 0,
    marketCapUsd: Number(attr.market_cap_usd ?? attr.fdv_usd ?? 0) || 0,
    liquidityUsd: Number(attr.reserve_in_usd ?? 0) || 0,
    volume5mUsd: Number(attr.volume_usd?.m5 ?? 0) || 0,
    volume1hUsd: Number(attr.volume_usd?.h1 ?? 0) || 0,
    volume24hUsd: Number(attr.volume_usd?.h24 ?? 0) || 0,
    change5mPct: Number(attr.price_change_percentage?.m5 ?? 0) || 0,
    change1hPct: Number(attr.price_change_percentage?.h1 ?? 0) || 0,
    change24hPct: Number(attr.price_change_percentage?.h24 ?? 0) || 0,
    buys1h: Number(attr.transactions?.h1?.buys ?? 0) || 0,
    sells1h: Number(attr.transactions?.h1?.sells ?? 0) || 0,
    ageMinutes,
    source,
  };
}

export async function fetchTrencesDiscoverFeed(
  chain: SupportedWeb3Chain,
  mode: "trending" | "new_pools" | "boosted" | "search",
  query?: string,
): Promise<{ rows: DiscoverPoolRow[]; fetchedAt: string }> {
  const net = mapGeckoNet(chain);

  if (mode === "search" && query && query.trim().length >= 2) {
    const res = await fetchLiveJson<{ pairs?: Array<Record<string, any>> }>(
      "dex-search",
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query.trim())}`,
      undefined,
      7_000,
    );
    const pairs = Array.isArray(res?.pairs) ? res.pairs : [];
    const rows: DiscoverPoolRow[] = pairs
      .filter((p) => {
        const c = String(p?.chainId ?? "").toLowerCase();
        return chain === "ethereum" ? c === "ethereum" : c === chain;
      })
      .slice(0, 40)
      .map((p) => ({
        chain,
        tokenAddress: String(p?.baseToken?.address ?? ""),
        poolAddress: String(p?.pairAddress ?? ""),
        symbol: String(p?.baseToken?.symbol ?? "TOKEN").slice(0, 24),
        name: String(p?.baseToken?.name ?? "Unknown").slice(0, 64),
        dexId: String(p?.dexId ?? "dex"),
        imageUrl: safeHttps(p?.info?.imageUrl),
        priceUsd: Number(p?.priceUsd ?? 0) || 0,
        marketCapUsd: Number(p?.marketCap ?? p?.fdv ?? 0) || 0,
        liquidityUsd: Number(p?.liquidity?.usd ?? 0) || 0,
        volume5mUsd: Number(p?.volume?.m5 ?? 0) || 0,
        volume1hUsd: Number(p?.volume?.h1 ?? 0) || 0,
        volume24hUsd: Number(p?.volume?.h24 ?? 0) || 0,
        change5mPct: Number(p?.priceChange?.m5 ?? 0) || 0,
        change1hPct: Number(p?.priceChange?.h1 ?? 0) || 0,
        change24hPct: Number(p?.priceChange?.h24 ?? 0) || 0,
        buys1h: Number(p?.txns?.h1?.buys ?? 0) || 0,
        sells1h: Number(p?.txns?.h1?.sells ?? 0) || 0,
        ageMinutes:
          typeof p?.pairCreatedAt === "number"
            ? Math.max(0, Math.round((Date.now() - p.pairCreatedAt) / 60_000))
            : null,
        source: "search" as const,
      }))
      .filter((r) => Boolean(r.tokenAddress));
    return { rows, fetchedAt: new Date().toISOString() };
  }

  return getOrLoad<{ rows: DiscoverPoolRow[]; fetchedAt: string }>(
    "trences:discover",
    `${chain}:${mode}`,
    20_000,
    async () => {
      if (mode === "boosted") {
        const boosts = await fetchLiveJson<Array<Record<string, any>>>(
          "dex-boosts-top",
          "https://api.dexscreener.com/token-boosts/top/v1",
          undefined,
          7_000,
        );
        const filtered = (Array.isArray(boosts) ? boosts : [])
          .filter((b) => String(b?.chainId ?? "").toLowerCase() === chain)
          .slice(0, 25);
        const boostMap = new Map<string, number>();
        for (const b of filtered) {
          boostMap.set(String(b.tokenAddress).toLowerCase(), Number(b.totalAmount ?? b.amount ?? 0));
        }
        const addrs = filtered.map((b) => String(b.tokenAddress)).filter(Boolean);
        if (addrs.length === 0) return { rows: [], fetchedAt: new Date().toISOString() };

        const pairRes = await fetchLiveJson<Array<Record<string, any>>>(
          "dex-tokens-v1",
          `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${encodeURIComponent(addrs.join(","))}`,
          undefined,
          7_500,
        );
        const byMint = new Map<string, DiscoverPoolRow>();
        for (const p of Array.isArray(pairRes) ? pairRes : []) {
          const addr = String(p?.baseToken?.address ?? "");
          if (!addr) continue;
          const liq = Number(p?.liquidity?.usd ?? 0) || 0;
          const prev = byMint.get(addr.toLowerCase());
          if (prev && prev.liquidityUsd >= liq) continue;
          byMint.set(addr.toLowerCase(), {
            chain,
            tokenAddress: addr,
            poolAddress: String(p?.pairAddress ?? ""),
            symbol: String(p?.baseToken?.symbol ?? "TOKEN").slice(0, 24),
            name: String(p?.baseToken?.name ?? "Unknown").slice(0, 64),
            dexId: String(p?.dexId ?? "dex"),
            imageUrl: safeHttps(p?.info?.imageUrl),
            priceUsd: Number(p?.priceUsd ?? 0) || 0,
            marketCapUsd: Number(p?.marketCap ?? p?.fdv ?? 0) || 0,
            liquidityUsd: liq,
            volume5mUsd: Number(p?.volume?.m5 ?? 0) || 0,
            volume1hUsd: Number(p?.volume?.h1 ?? 0) || 0,
            volume24hUsd: Number(p?.volume?.h24 ?? 0) || 0,
            change5mPct: Number(p?.priceChange?.m5 ?? 0) || 0,
            change1hPct: Number(p?.priceChange?.h1 ?? 0) || 0,
            change24hPct: Number(p?.priceChange?.h24 ?? 0) || 0,
            buys1h: Number(p?.txns?.h1?.buys ?? 0) || 0,
            sells1h: Number(p?.txns?.h1?.sells ?? 0) || 0,
            ageMinutes:
              typeof p?.pairCreatedAt === "number"
                ? Math.max(0, Math.round((Date.now() - p.pairCreatedAt) / 60_000))
                : null,
            source: "boosted",
            boostAmount: boostMap.get(addr.toLowerCase()) ?? 0,
          });
        }
        return {
          rows: Array.from(byMint.values()).sort((a, b) => (b.boostAmount ?? 0) - (a.boostAmount ?? 0)),
          fetchedAt: new Date().toISOString(),
        };
      }

      const path = mode === "new_pools" ? "new_pools" : "trending_pools";
      const gecko = await fetchLiveJson<{ data?: Array<Record<string, any>> }>(
        `gecko-${path}`,
        `https://api.geckoterminal.com/api/v2/networks/${net}/${path}?page=1`,
        { headers: { Accept: "application/json;version=20230203" } },
        7_500,
      );
      const rows = (Array.isArray(gecko?.data) ? gecko.data : [])
        .map((item) => parseGeckoPool(chain, item, mode))
        .filter((r): r is DiscoverPoolRow => r !== null);
      return { rows, fetchedAt: new Date().toISOString() };
    },
    { staleTtlMs: 120_000, sharedL2: false },
  );
}

/* ========================= 3. LIVE SWAP TAPE, TOP HOLDERS & DEX PAID ========================= */

export type LiveSwapTradeRow = {
  txHash: string;
  kind: "buy" | "sell";
  timestamp: string;
  volumeUsd: number;
  priceUsd: number;
  makerAddress: string;
};

export type TopHolderRow = {
  address: string;
  pct: number;
  uiAmount: number;
  isInsider: boolean;
};

export type TokenDeepForensics = {
  dexPaid: boolean;
  dexBoostCount: number;
  creatorAddress: string | null;
  tokenProgram: string | null;
  rugCheckRisks: Array<{ name: string; description: string; level: string; score: number }>;
  topHolders: TopHolderRow[];
  liveTrades: LiveSwapTradeRow[];
};

export async function fetchTokenDeepForensics(
  chain: SupportedWeb3Chain,
  tokenAddress: string,
  pairAddress: string | null,
): Promise<TokenDeepForensics> {
  const net = mapGeckoNet(chain);
  const [dexOrders, rcReport, tradesRes] = await Promise.all([
    fetchLiveJson<{ orders?: Array<{ type?: string; status?: string }>; boosts?: Array<unknown> }>(
      "dex-orders",
      `https://api.dexscreener.com/orders/v1/${encodeURIComponent(chain)}/${encodeURIComponent(tokenAddress)}`,
      undefined,
      6_000,
    ),
    chain === "solana"
      ? fetchLiveJson<Record<string, any>>(
          "rugcheck-full",
          `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(tokenAddress)}/report`,
          undefined,
          7_000,
        )
      : Promise.resolve(null),
    pairAddress
      ? fetchLiveJson<{ data?: Array<{ attributes?: Record<string, any> }> }>(
          "gecko-trades",
          `https://api.geckoterminal.com/api/v2/networks/${net}/pools/${encodeURIComponent(pairAddress)}/trades`,
          { headers: { Accept: "application/json;version=20230203" } },
          7_000,
        )
      : Promise.resolve(null),
  ]);

  const ordersArr = Array.isArray(dexOrders?.orders) ? dexOrders.orders : [];
  const dexPaid = ordersArr.some(
    (o) =>
      String(o?.status ?? "").toLowerCase() === "approved" &&
      String(o?.type ?? "").toLowerCase().includes("tokenprofile"),
  );
  const dexBoostCount = Array.isArray(dexOrders?.boosts) ? dexOrders.boosts.length : 0;

  const topHolders: TopHolderRow[] = Array.isArray(rcReport?.topHolders)
    ? rcReport.topHolders.slice(0, 15).map((h: any) => ({
        address: String(h.address ?? h.owner ?? ""),
        pct: Number(h.pct ?? 0) || 0,
        uiAmount: Number(h.uiAmount ?? 0) || 0,
        isInsider: Boolean(h.insider),
      }))
    : [];

  const rugCheckRisks = Array.isArray(rcReport?.risks)
    ? rcReport.risks.slice(0, 12).map((r: any) => ({
        name: String(r.name ?? "Risk"),
        description: String(r.description ?? ""),
        level: String(r.level ?? "warn"),
        score: Number(r.score ?? 0) || 0,
      }))
    : [];

  const liveTrades: LiveSwapTradeRow[] = Array.isArray(tradesRes?.data)
    ? tradesRes.data.slice(0, 30).map((t) => {
        const a = t.attributes ?? {};
        return {
          txHash: String(a.tx_hash ?? ""),
          kind: String(a.kind ?? "buy").toLowerCase() === "sell" ? "sell" : "buy",
          timestamp: String(a.block_timestamp ?? ""),
          volumeUsd: Number(a.volume_in_usd ?? 0) || 0,
          priceUsd: Number(a.price_to_in_usd ?? a.price_from_in_usd ?? 0) || 0,
          makerAddress: String(a.tx_from_address ?? ""),
        };
      })
    : [];

  return {
    dexPaid,
    dexBoostCount,
    creatorAddress: typeof rcReport?.creator === "string" ? rcReport.creator : null,
    tokenProgram: typeof rcReport?.tokenProgram === "string" ? rcReport.tokenProgram : null,
    rugCheckRisks,
    topHolders,
    liveTrades,
  };
}

/* ========================= 4. HYPERLIQUID PERPETUALS API ========================= */

export type HyperliquidPerpMarket = {
  coin: string;
  maxLeverage: number;
  markPx: number;
  oraclePx: number;
  prevDayPx: number;
  change24hPct: number;
  fundingHourlyPct: number;
  fundingAnnualizedPct: number;
  openInterestCoins: number;
  openInterestUsd: number;
  volume24hUsd: number;
};

export async function fetchHyperliquidPerpetuals(): Promise<{
  markets: HyperliquidPerpMarket[];
  fetchedAt: string;
}> {
  return getOrLoad(
    "trences:hl",
    "perps",
    15_000,
    async () => {
      const res = await fetchLiveJson<[
        { universe?: Array<{ name?: string; maxLeverage?: number }> },
        Array<Record<string, any>>,
      ]>(
        "hyperliquid-meta",
        "https://api.hyperliquid.xyz/info",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "metaAndAssetCtxs" }),
        },
        7_500,
      );

      const universe = Array.isArray(res?.[0]?.universe) ? res[0].universe : [];
      const ctxs = Array.isArray(res?.[1]) ? res[1] : [];
      const markets: HyperliquidPerpMarket[] = [];

      for (let i = 0; i < Math.min(universe.length, ctxs.length); i++) {
        const u = universe[i];
        const c = ctxs[i] ?? {};
        const coin = String(u?.name ?? "").trim();
        if (!coin) continue;
        const markPx = Number(c.markPx ?? c.midPx ?? 0) || 0;
        const oraclePx = Number(c.oraclePx ?? markPx) || 0;
        const prevDayPx = Number(c.prevDayPx ?? markPx) || 0;
        const change24hPct = prevDayPx > 0 ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0;
        const funding = Number(c.funding ?? 0) || 0;
        const oiCoins = Number(c.openInterest ?? 0) || 0;
        const vol24h = Number(c.dayNtlVlm ?? 0) || 0;
        if (markPx <= 0) continue;

        markets.push({
          coin,
          maxLeverage: Number(u?.maxLeverage ?? 20) || 20,
          markPx,
          oraclePx,
          prevDayPx,
          change24hPct,
          fundingHourlyPct: funding * 100,
          fundingAnnualizedPct: funding * 24 * 365 * 100,
          openInterestCoins: oiCoins,
          openInterestUsd: oiCoins * markPx,
          volume24hUsd: vol24h,
        });
      }

      markets.sort((a, b) => b.volume24hUsd - a.volume24hUsd);
      return { markets, fetchedAt: new Date().toISOString() };
    },
    { staleTtlMs: 90_000, sharedL2: false },
  );
}

export type HyperliquidOrderbook = {
  coin: string;
  bids: Array<{ px: number; sz: number; n: number }>;
  asks: Array<{ px: number; sz: number; n: number }>;
  candles: Array<{ ts: number; open: number; high: number; low: number; close: number }>;
};

export async function fetchHyperliquidCoinDetail(coin: string): Promise<HyperliquidOrderbook> {
  const clean = coin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 16) || "SOL";
  const now = Date.now();
  const start = now - 6 * 60 * 60 * 1000;

  const [book, candles] = await Promise.all([
    fetchLiveJson<{ levels?: [Array<{ px: string; sz: string; n: number }>, Array<{ px: string; sz: string; n: number }>] }>(
      "hyperliquid-l2",
      "https://api.hyperliquid.xyz/info",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "l2Book", coin: clean }),
      },
      6_000,
    ),
    fetchLiveJson<Array<{ t: number; o: string; h: string; l: string; c: string }>>(
      "hyperliquid-candles",
      "https://api.hyperliquid.xyz/info",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "candleSnapshot",
          req: { coin: clean, interval: "15m", startTime: start, endTime: now },
        }),
      },
      6_000,
    ),
  ]);

  return {
    coin: clean,
    bids: (book?.levels?.[0] ?? []).slice(0, 12).map((l) => ({
      px: Number(l.px) || 0,
      sz: Number(l.sz) || 0,
      n: Number(l.n) || 0,
    })),
    asks: (book?.levels?.[1] ?? []).slice(0, 12).map((l) => ({
      px: Number(l.px) || 0,
      sz: Number(l.sz) || 0,
      n: Number(l.n) || 0,
    })),
    candles: (Array.isArray(candles) ? candles : []).slice(-40).map((c) => ({
      ts: Number(c.t) || 0,
      open: Number(c.o) || 0,
      high: Number(c.h) || 0,
      low: Number(c.l) || 0,
      close: Number(c.c) || 0,
    })),
  };
}

/* ========================= 5. DEFILLAMA LIVE YIELD POOLS ========================= */

export type DefiYieldPoolRow = {
  poolId: string;
  chain: string;
  project: string;
  symbol: string;
  tvlUsd: number;
  apy: number;
  apyBase: number;
  apyReward: number;
  stablecoin: boolean;
  ilRisk: string;
};

export async function fetchDefiLlamaYieldPools(chainFilter: "Solana" | "Base" | "BSC" | "Ethereum" | "All"): Promise<{
  pools: DefiYieldPoolRow[];
  fetchedAt: string;
}> {
  const allPools = await getOrLoad<DefiYieldPoolRow[]>(
    "trences:defillama",
    "yields",
    180_000,
    async () => {
      const res = await fetchLiveJson<{ data?: Array<Record<string, any>> }>(
        "defillama-yields",
        "https://yields.llama.fi/pools",
        undefined,
        10_000,
      );
      const allowedChains = new Set(["Solana", "Base", "BSC", "Ethereum"]);
      return (Array.isArray(res?.data) ? res.data : [])
        .filter((p) => allowedChains.has(String(p.chain ?? "")) && Number(p.tvlUsd ?? 0) >= 500_000)
        .map((p) => ({
          poolId: String(p.pool ?? ""),
          chain: String(p.chain ?? ""),
          project: String(p.project ?? ""),
          symbol: String(p.symbol ?? ""),
          tvlUsd: Number(p.tvlUsd ?? 0) || 0,
          apy: Number(p.apy ?? 0) || 0,
          apyBase: Number(p.apyBase ?? 0) || 0,
          apyReward: Number(p.apyReward ?? 0) || 0,
          stablecoin: Boolean(p.stablecoin),
          ilRisk: String(p.ilRisk ?? "no"),
        }))
        .sort((a, b) => b.tvlUsd - a.tvlUsd)
        .slice(0, 200);
    },
    { staleTtlMs: 600_000, sharedL2: false },
  );

  const filtered =
    chainFilter === "All" ? allPools : allPools.filter((p) => p.chain === chainFilter);
  return { pools: filtered.slice(0, 80), fetchedAt: new Date().toISOString() };
}

/* ========================= 6. RUGCHECK VISION & WALLET RPC ACTIVITY ========================= */

export type RugCheckFeedToken = {
  mint: string;
  symbol: string;
  name: string;
  creator: string | null;
  createdAt: string | null;
  verified: boolean;
  jupStrict: boolean;
};

export async function fetchRugCheckVisionFeeds(): Promise<{
  verifiedTokens: RugCheckFeedToken[];
  newTokens: RugCheckFeedToken[];
  fetchedAt: string;
}> {
  return getOrLoad(
    "trences:vision",
    "rugcheck",
    25_000,
    async () => {
      const [verifiedRes, newRes] = await Promise.all([
        fetchLiveJson<Array<Record<string, any>>>(
          "rugcheck-verified",
          "https://api.rugcheck.xyz/v1/stats/verified",
          undefined,
          7_000,
        ),
        fetchLiveJson<Array<Record<string, any>>>(
          "rugcheck-new",
          "https://api.rugcheck.xyz/v1/stats/new_tokens",
          undefined,
          7_000,
        ),
      ]);

      const verifiedTokens: RugCheckFeedToken[] = (Array.isArray(verifiedRes) ? verifiedRes : [])
        .slice(0, 30)
        .map((t) => ({
          mint: String(t.mint ?? ""),
          symbol: String(t.symbol ?? "TOKEN").slice(0, 24),
          name: String(t.name ?? "").slice(0, 64),
          creator: typeof t.payer === "string" ? t.payer : typeof t.creator === "string" ? t.creator : null,
          createdAt: typeof t.createdAt === "string" ? t.createdAt : null,
          verified: true,
          jupStrict: Boolean(t.jup_strict),
        }))
        .filter((t) => Boolean(t.mint));

      const newTokens: RugCheckFeedToken[] = (Array.isArray(newRes) ? newRes : [])
        .slice(0, 30)
        .map((t) => ({
          mint: String(t.mint ?? ""),
          symbol: String(t.symbol || "NEW").slice(0, 24),
          name: String(t.name || t.mint?.slice(0, 8) || "New Mint").slice(0, 64),
          creator: typeof t.creator === "string" ? t.creator : null,
          createdAt: typeof t.createAt === "string" ? t.createAt : typeof t.createdAt === "string" ? t.createdAt : null,
          verified: false,
          jupStrict: false,
        }))
        .filter((t) => Boolean(t.mint));

      return { verifiedTokens, newTokens, fetchedAt: new Date().toISOString() };
    },
    { staleTtlMs: 120_000, sharedL2: false },
  );
}

export type SolanaWalletSignatureRow = {
  signature: string;
  slot: number;
  blockTimeIso: string | null;
  err: boolean;
  memo: string | null;
};

export async function fetchSolanaWalletSignatures(
  walletAddress: string,
  limit = 15,
): Promise<SolanaWalletSignatureRow[]> {
  if (!isValidTokenAddress("solana", walletAddress)) return [];
  const rpcUrl = process.env["HELIUS_RPC_URL"]?.trim().startsWith("https://mainnet.helius-rpc.com/")
    ? process.env["HELIUS_RPC_URL"].trim()
    : "https://api.mainnet-beta.solana.com";

  const res = await fetchLiveJson<{
    result?: Array<{ signature?: string; slot?: number; blockTime?: number | null; err?: unknown; memo?: string | null }>;
  }>(
    "solana-sigs",
    rpcUrl,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getSignaturesForAddress",
        params: [walletAddress, { limit: Math.min(25, Math.max(1, limit)) }],
      }),
    },
    6_500,
  );

  return (Array.isArray(res?.result) ? res.result : []).map((s) => ({
    signature: String(s.signature ?? ""),
    slot: Number(s.slot ?? 0) || 0,
    blockTimeIso: typeof s.blockTime === "number" ? new Date(s.blockTime * 1000).toISOString() : null,
    err: Boolean(s.err),
    memo: typeof s.memo === "string" ? s.memo.slice(0, 120) : null,
  }));
}
