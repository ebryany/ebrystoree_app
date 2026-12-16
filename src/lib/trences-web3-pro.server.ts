/**
 * Real Multi-Chain Pro Web3 Services (Fase 2 & Fase 3 Zero-Key Live Capabilities - Server-only).
 *
 * ZERO MOCKUPS / ZERO HARDCODED DATA:
 * 1. Jito Block Engine (`getTipAccounts`, regional RTT probe, `getBundleStatuses`)
 * 2. Solana Parsed Swap Decoder (`getParsedTransaction`), CEX Hot-Wallet Labeling & Synthetic Sell Honeypot Check
 * 3. Solana Native Stake Validators (`getVoteAccounts`), Wallet Stake Accounts & LST/Stablecoin Peg Guard
 * 4. Multi-Chain EVM Live RPC (Base / BSC / Ethereum): Gas, Native Balance, ERC-20 Balance & Allowance (`eth_call`)
 * 5. OpenChain 4-Byte Calldata Signature Decoder (`api.openchain.xyz`)
 * 6. Cross-Chain Bridge Live Quote Comparator (`dln.debridge.finance`)
 * 7. Hyperliquid Account Clearinghouse, Funding Rate Arbitrage Scanner & HLP Vault Live Stats
 * 8. Live Upstream Web3 Provider Health Matrix & Indonesian PMK 68/2022 Crypto Tax Estimator
 */
import {
  SOL_NATIVE_MINT,
  assertAllowedWeb3Url,
  isValidTokenAddress,
} from "./owner-finance-web3.server";
import { fetchHyperliquidPerpetuals, fetchLiveJupiterPricesUsd } from "./trences-apis.server";
import { callSolanaRpc } from "./trences-web3-exec.server";
import { getOrLoad } from "./server-cache.server";

async function fetchProJson<T>(rawUrl: string, init?: RequestInit, timeoutMs = 7_500): Promise<T | null> {
  const parsed = assertAllowedWeb3Url(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(parsed.toString(), {
      ...init,
      redirect: "error",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "TerasWeb3Pro/3.0",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* ========================= 1. JITO BLOCK ENGINE & REGIONAL RTT ========================= */

export type JitoEngineStatus = {
  tipAccounts: string[];
  regions: Array<{ name: string; host: string; latencyMs: number | null; ok: boolean }>;
  fetchedAt: string;
};

export async function fetchJitoBlockEngineStatus(): Promise<JitoEngineStatus> {
  return getOrLoad<JitoEngineStatus>(
    "trences:jito-engine",
    "status",
    45_000,
    async () => {
      const regionDefs = [
        { name: "Global", host: "mainnet.block-engine.jito.wtf" },
        { name: "Tokyo", host: "tokyo.mainnet.block-engine.jito.wtf" },
        { name: "Amsterdam", host: "amsterdam.mainnet.block-engine.jito.wtf" },
        { name: "New York", host: "ny.mainnet.block-engine.jito.wtf" },
      ];

      let tipAccounts: string[] = [];
      const regions = await Promise.all(
        regionDefs.map(async (r) => {
          const t0 = Date.now();
          const data = await fetchProJson<{ result?: string[] }>(
            `https://${r.host}/api/v1/bundles`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTipAccounts", params: [] }),
            },
            5_000,
          );
          const ms = Date.now() - t0;
          if (Array.isArray(data?.result) && data.result.length > 0 && tipAccounts.length === 0) {
            tipAccounts = data.result.map(String);
          }
          return {
            name: r.name,
            host: r.host,
            latencyMs: data?.result ? ms : null,
            ok: Boolean(data?.result),
          };
        }),
      );

      regions.sort((a, b) => (a.latencyMs ?? 99_999) - (b.latencyMs ?? 99_999));
      return { tipAccounts, regions, fetchedAt: new Date().toISOString() };
    },
    { staleTtlMs: 180_000, sharedL2: false },
  );
}

/* ========================= 2. PARSED SWAP DECODER, CEX LABELS & HONEYPOT CHECK ========================= */

export const KNOWN_SOLANA_CEX_WALLETS: Record<string, string> = {
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9": "Binance Hot Wallet 2",
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S": "Binance Cold/Hot",
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2": "Bybit Hot Wallet",
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS": "Coinbase Hot Wallet",
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD": "OKX Hot Wallet",
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5": "Kraken Hot Wallet",
  "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w": "Gate.io Hot Wallet",
};

export const CANONICAL_SOLANA_SYMBOLS: Record<string, string> = {
  SOL: SOL_NATIVE_MINT,
  WSOL: SOL_NATIVE_MINT,
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  JITOSOL: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
  MSOL: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
};

export function checkSpoofedSolanaTicker(symbol: string, mint: string): {
  isSpoofed: boolean;
  canonicalMint: string | null;
} {
  const sym = symbol.trim().toUpperCase().replace(/^\$/, "");
  const canonical = CANONICAL_SOLANA_SYMBOLS[sym] ?? null;
  if (!canonical) return { isSpoofed: false, canonicalMint: null };
  return { isSpoofed: canonical !== mint.trim(), canonicalMint: canonical };
}

export type ParsedWalletSwapRow = {
  signature: string;
  blockTimeIso: string | null;
  action: "BUY" | "SELL" | "TRANSFER" | "OTHER";
  solDelta: number;
  mintTraded: string | null;
  tokenDelta: number;
  counterpartyLabel: string | null;
  feeSol: number;
  err: boolean;
};

export async function fetchParsedSolanaWalletSwaps(
  walletAddress: string,
  limit = 6,
): Promise<ParsedWalletSwapRow[]> {
  if (!isValidTokenAddress("solana", walletAddress)) return [];
  const sigRes = await callSolanaRpc<
    Array<{ signature?: string; blockTime?: number | null; err?: unknown }>
  >("getSignaturesForAddress", [walletAddress, { limit: Math.min(8, Math.max(1, limit)) }]);

  if ("error" in sigRes || !Array.isArray(sigRes.result)) return [];
  const sigs = sigRes.result.map((s) => String(s.signature ?? "")).filter(Boolean);
  if (sigs.length === 0) return [];

  const rows: ParsedWalletSwapRow[] = [];
  for (const sig of sigs.slice(0, 5)) {
    const txRes = await callSolanaRpc<any>("getTransaction", [
      sig,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" },
    ]);
    if ("error" in txRes || !txRes.result) continue;

    const tx = txRes.result;
    const keys: string[] = (tx?.transaction?.message?.accountKeys ?? []).map((k: any) =>
      typeof k === "string" ? k : String(k?.pubkey ?? ""),
    );
    const walletIdx = keys.findIndex((k) => k === walletAddress);
    const preSol = walletIdx >= 0 ? Number(tx?.meta?.preBalances?.[walletIdx] ?? 0) : 0;
    const postSol = walletIdx >= 0 ? Number(tx?.meta?.postBalances?.[walletIdx] ?? 0) : 0;
    const feeSol = Number(tx?.meta?.fee ?? 0) / 1e9;
    const solDelta = (postSol - preSol) / 1e9;

    const preTokens: any[] = tx?.meta?.preTokenBalances ?? [];
    const postTokens: any[] = tx?.meta?.postTokenBalances ?? [];
    const deltaByMint = new Map<string, number>();

    for (const pt of preTokens) {
      if (pt?.owner === walletAddress && pt?.mint && pt.mint !== SOL_NATIVE_MINT) {
        const amt = Number(pt?.uiTokenAmount?.uiAmount ?? 0) || 0;
        deltaByMint.set(String(pt.mint), (deltaByMint.get(String(pt.mint)) ?? 0) - amt);
      }
    }
    for (const pt of postTokens) {
      if (pt?.owner === walletAddress && pt?.mint && pt.mint !== SOL_NATIVE_MINT) {
        const amt = Number(pt?.uiTokenAmount?.uiAmount ?? 0) || 0;
        deltaByMint.set(String(pt.mint), (deltaByMint.get(String(pt.mint)) ?? 0) + amt);
      }
    }

    let mintTraded: string | null = null;
    let tokenDelta = 0;
    for (const [m, d] of deltaByMint.entries()) {
      if (Math.abs(d) > Math.abs(tokenDelta)) {
        mintTraded = m;
        tokenDelta = d;
      }
    }

    let counterpartyLabel: string | null = null;
    for (const k of keys) {
      if (k !== walletAddress && KNOWN_SOLANA_CEX_WALLETS[k]) {
        counterpartyLabel = KNOWN_SOLANA_CEX_WALLETS[k];
        break;
      }
    }

    let action: ParsedWalletSwapRow["action"] = "OTHER";
    if (mintTraded && tokenDelta > 0 && solDelta < -0.0005) action = "BUY";
    else if (mintTraded && tokenDelta < 0 && solDelta > 0.0005) action = "SELL";
    else if (Math.abs(solDelta) > 0.002) action = "TRANSFER";

    rows.push({
      signature: sig,
      blockTimeIso: typeof tx?.blockTime === "number" ? new Date(tx.blockTime * 1000).toISOString() : null,
      action,
      solDelta,
      mintTraded,
      tokenDelta,
      counterpartyLabel,
      feeSol,
      err: Boolean(tx?.meta?.err),
    });
  }

  return rows;
}

export async function runSyntheticSellHoneypotCheck(tokenMint: string): Promise<{
  sellable: boolean;
  roundTripLossPct: number | null;
  buyRoute: string[];
  sellRoute: string[];
  verdict: string;
}> {
  if (!isValidTokenAddress("solana", tokenMint)) {
    return { sellable: false, roundTripLossPct: null, buyRoute: [], sellRoute: [], verdict: "Mint tidak valid." };
  }
  const testLamports = "100000000"; // 0.1 SOL synthetic quote test
  const buyQuote = await fetchProJson<Record<string, any>>(
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_NATIVE_MINT}&outputMint=${encodeURIComponent(tokenMint)}&amount=${testLamports}&slippageBps=300`,
    undefined,
    6_500,
  );
  if (!buyQuote?.outAmount || BigInt(String(buyQuote.outAmount)) <= 0n) {
    return {
      sellable: false,
      roundTripLossPct: null,
      buyRoute: [],
      sellRoute: [],
      verdict: "Belum terindeks di Jupiter DEX (kemungkinan masih di kurva Pump.fun atau tidak likuid).",
    };
  }
  const sellQuote = await fetchProJson<Record<string, any>>(
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(tokenMint)}&outputMint=${SOL_NATIVE_MINT}&amount=${encodeURIComponent(String(buyQuote.outAmount))}&slippageBps=300`,
    undefined,
    6_500,
  );
  if (!sellQuote?.outAmount || BigInt(String(sellQuote.outAmount)) <= 0n) {
    return {
      sellable: false,
      roundTripLossPct: 100,
      buyRoute: (buyQuote.routePlan ?? []).map((r: any) => String(r?.swapInfo?.label ?? "")).filter(Boolean),
      sellRoute: [],
      verdict: "BAHAYA HONEYPOT: Rute beli tersedia tetapi rute jual balik ke SOL gagal / 0 output.",
    };
  }

  const outBack = Number(sellQuote.outAmount);
  const lossPct = Math.max(0, ((100_000_000 - outBack) / 100_000_000) * 100);
  return {
    sellable: true,
    roundTripLossPct: Number(lossPct.toFixed(2)),
    buyRoute: (buyQuote.routePlan ?? []).map((r: any) => String(r?.swapInfo?.label ?? "")).filter(Boolean).slice(0, 3),
    sellRoute: (sellQuote.routePlan ?? []).map((r: any) => String(r?.swapInfo?.label ?? "")).filter(Boolean).slice(0, 3),
    verdict:
      lossPct > 15
        ? `PERINGATAN PAJAK/SLIPPAGE TINGGI: Round-trip 0.1 SOL menyusut ${lossPct.toFixed(1)}%.`
        : `CLEAN SELLABLE: Round-trip 0.1 SOL sehat (spread/fee ${lossPct.toFixed(2)}%).`,
  };
}

/* ========================= 3. SOLANA STAKE VALIDATORS & LST / STABLECOIN PEG ========================= */

export type SolanaStakingAndPegOverview = {
  activeValidatorsCount: number;
  delinquentValidatorsCount: number;
  topValidators: Array<{ votePubkey: string; commission: number; activatedStakeSol: number }>;
  stablecoins: Array<{ symbol: string; mint: string; priceUsd: number; deviationPct: number; depegAlert: boolean }>;
  lstTokens: Array<{ symbol: string; mint: string; priceUsd: number; ratioToSol: number }>;
  fetchedAt: string;
};

export async function fetchSolanaStakingAndPegOverview(): Promise<SolanaStakingAndPegOverview> {
  return getOrLoad<SolanaStakingAndPegOverview>(
    "trences:stake-peg",
    "v1",
    60_000,
    async () => {
      const stableDefs = [
        { symbol: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
        { symbol: "USDT", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
        { symbol: "PYUSD", mint: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo" },
      ];
      const lstDefs = [
        { symbol: "JitoSOL", mint: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn" },
        { symbol: "mSOL", mint: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So" },
        { symbol: "bSOL", mint: "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1" },
        { symbol: "JLP", mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4" },
      ];

      const [voteRes, prices] = await Promise.all([
        callSolanaRpc<{ current?: any[]; delinquent?: any[] }>("getVoteAccounts", [{ commitment: "confirmed" }]),
        fetchLiveJupiterPricesUsd([
          SOL_NATIVE_MINT,
          ...stableDefs.map((s) => s.mint),
          ...lstDefs.map((l) => l.mint),
        ]),
      ]);

      const current = !("error" in voteRes) && Array.isArray(voteRes.result?.current) ? voteRes.result.current : [];
      const delinquent = !("error" in voteRes) && Array.isArray(voteRes.result?.delinquent) ? voteRes.result.delinquent : [];

      const topValidators = current
        .filter((v) => Number(v.commission ?? 100) <= 5)
        .map((v) => ({
          votePubkey: String(v.votePubkey ?? ""),
          commission: Number(v.commission ?? 0),
          activatedStakeSol: Math.round(Number(v.activatedStake ?? 0) / 1e9),
        }))
        .sort((a, b) => b.activatedStakeSol - a.activatedStakeSol)
        .slice(0, 8);

      const solUsd = prices[SOL_NATIVE_MINT] ?? 0;

      const stablecoins = stableDefs.map((s) => {
        const px = prices[s.mint] ?? 0;
        const dev = px > 0 ? Math.abs(px - 1) * 100 : 0;
        return {
          ...s,
          priceUsd: px,
          deviationPct: Number(dev.toFixed(3)),
          depegAlert: px > 0 && dev > 0.5,
        };
      });

      const lstTokens = lstDefs.map((l) => {
        const px = prices[l.mint] ?? 0;
        return {
          ...l,
          priceUsd: px,
          ratioToSol: solUsd > 0 && px > 0 ? Number((px / solUsd).toFixed(4)) : 0,
        };
      });

      return {
        activeValidatorsCount: current.length,
        delinquentValidatorsCount: delinquent.length,
        topValidators,
        stablecoins,
        lstTokens,
        fetchedAt: new Date().toISOString(),
      };
    },
    { staleTtlMs: 300_000, sharedL2: false },
  );
}

/* ========================= 4. MULTI-CHAIN EVM RPC, ALLOWANCE SCANNER & OPENCHAIN ========================= */

export type EvmChainKey = "base" | "bsc" | "ethereum";

const EVM_RPC_URLS: Record<EvmChainKey, { chainId: number; name: string; symbol: string; url: string }> = {
  base: { chainId: 8453, name: "Base Mainnet", symbol: "ETH", url: "https://mainnet.base.org" },
  bsc: { chainId: 56, name: "BNB Smart Chain", symbol: "BNB", url: "https://bsc-rpc.publicnode.com" },
  ethereum: { chainId: 1, name: "Ethereum Mainnet", symbol: "ETH", url: "https://ethereum-rpc.publicnode.com" },
};

const CANONICAL_EVM_TOKENS: Record<
  EvmChainKey,
  Array<{ symbol: string; address: string; decimals: number; routers: Array<{ name: string; address: string }> }>
> = {
  base: [
    {
      symbol: "USDC",
      address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      decimals: 6,
      routers: [
        { name: "Uniswap Permit2", address: "0x000000000022D473030F116dDEE9F6B43aC78BA3" },
        { name: "1inch v6 Router", address: "0x111111125421cA6dc452d289314280a0f8842A65" },
      ],
    },
    {
      symbol: "WETH",
      address: "0x4200000000000000000000000000000000000006",
      decimals: 18,
      routers: [{ name: "Uniswap Permit2", address: "0x000000000022D473030F116dDEE9F6B43aC78BA3" }],
    },
  ],
  bsc: [
    {
      symbol: "USDT",
      address: "0x55d398326f99059fF775485246999027B3197955",
      decimals: 18,
      routers: [
        { name: "PancakeSwap v3 Router", address: "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4" },
        { name: "Uniswap Permit2", address: "0x000000000022D473030F116dDEE9F6B43aC78BA3" },
      ],
    },
    {
      symbol: "USDC",
      address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
      decimals: 18,
      routers: [{ name: "PancakeSwap v3 Router", address: "0x13f4EA83D0bd40E75C8222255bc855a974568Dd4" }],
    },
  ],
  ethereum: [
    {
      symbol: "USDC",
      address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      decimals: 6,
      routers: [
        { name: "Uniswap Permit2", address: "0x000000000022D473030F116dDEE9F6B43aC78BA3" },
        { name: "1inch v6 Router", address: "0x111111125421cA6dc452d289314280a0f8842A65" },
      ],
    },
    {
      symbol: "USDT",
      address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      decimals: 6,
      routers: [{ name: "Uniswap Permit2", address: "0x000000000022D473030F116dDEE9F6B43aC78BA3" }],
    },
  ],
};

async function callEvmRpc<T>(chain: EvmChainKey, method: string, params: unknown[]): Promise<T | null> {
  const cfg = EVM_RPC_URLS[chain];
  const res = await fetchProJson<{ result?: T }>(
    cfg.url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    },
    6_000,
  );
  return res?.result ?? null;
}

function pad32(addrHex: string): string {
  return addrHex.toLowerCase().replace(/^0x/, "").padStart(64, "0");
}

export type EvmNetworkTelemetry = {
  chain: EvmChainKey;
  chainId: number;
  name: string;
  symbol: string;
  gasGwei: number | null;
  blockNumber: number | null;
};

export async function fetchEvmGasTelemetry(): Promise<EvmNetworkTelemetry[]> {
  return getOrLoad<EvmNetworkTelemetry[]>(
    "trences:evm-gas",
    "all",
    20_000,
    async () => {
      const chains: EvmChainKey[] = ["base", "bsc", "ethereum"];
      return Promise.all(
        chains.map(async (c) => {
          const cfg = EVM_RPC_URLS[c];
          const [gasHex, blkHex] = await Promise.all([
            callEvmRpc<string>(c, "eth_gasPrice", []),
            callEvmRpc<string>(c, "eth_blockNumber", []),
          ]);
          const gasWei = gasHex ? Number(BigInt(gasHex)) : null;
          const blockNumber = blkHex ? Number(BigInt(blkHex)) : null;
          return {
            chain: c,
            chainId: cfg.chainId,
            name: cfg.name,
            symbol: cfg.symbol,
            gasGwei: gasWei !== null ? Number((gasWei / 1e9).toFixed(3)) : null,
            blockNumber,
          };
        }),
      );
    },
    { staleTtlMs: 90_000, sharedL2: false },
  );
}

export type EvmAllowanceRow = {
  chain: EvmChainKey;
  chainId: number;
  tokenSymbol: string;
  tokenAddress: string;
  balanceUi: number;
  spenderName: string;
  spenderAddress: string;
  allowanceRaw: string;
  isUnlimited: boolean;
  hasActiveAllowance: boolean;
};

export async function fetchEvmWalletAllowances(
  chain: EvmChainKey,
  evmAddress: string,
): Promise<{
  nativeBalance: number;
  nativeSymbol: string;
  allowances: EvmAllowanceRow[];
} | null> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(evmAddress.trim())) return null;
  const cleanAddr = evmAddress.trim();
  const cfg = EVM_RPC_URLS[chain];
  const balHex = await callEvmRpc<string>(chain, "eth_getBalance", [cleanAddr, "latest"]);
  const nativeBalance = balHex ? Number(BigInt(balHex)) / 1e18 : 0;

  const tokens = CANONICAL_EVM_TOKENS[chain];
  const allowances: EvmAllowanceRow[] = [];

  for (const tok of tokens) {
    // balanceOf(address) selector = 0x70a08231
    const balData = `0x70a08231${pad32(cleanAddr)}`;
    const tokBalHex = await callEvmRpc<string>(chain, "eth_call", [{ to: tok.address, data: balData }, "latest"]);
    const rawBal = tokBalHex && tokBalHex !== "0x" ? BigInt(tokBalHex) : 0n;
    const balanceUi = Number(rawBal) / 10 ** tok.decimals;

    for (const router of tok.routers) {
      // allowance(address,address) selector = 0xdd62ed3e
      const allowData = `0xdd62ed3e${pad32(cleanAddr)}${pad32(router.address)}`;
      const allowHex = await callEvmRpc<string>(chain, "eth_call", [{ to: tok.address, data: allowData }, "latest"]);
      const rawAllow = allowHex && allowHex !== "0x" ? BigInt(allowHex) : 0n;
      const isUnlimited = rawAllow > 10n ** 30n;
      allowances.push({
        chain,
        chainId: cfg.chainId,
        tokenSymbol: tok.symbol,
        tokenAddress: tok.address,
        balanceUi,
        spenderName: router.name,
        spenderAddress: router.address,
        allowanceRaw: rawAllow.toString(),
        isUnlimited,
        hasActiveAllowance: rawAllow > 0n,
      });
    }
  }

  return { nativeBalance, nativeSymbol: cfg.symbol, allowances };
}

export async function decodeEvmCalldataSignature(hexInput: string): Promise<{
  selector: string;
  matches: string[];
}> {
  const clean = hexInput.trim().toLowerCase();
  const normalized = clean.startsWith("0x") ? clean : `0x${clean}`;
  const selector = normalized.slice(0, 10);
  if (!/^0x[a-f0-9]{8}$/.test(selector)) {
    return { selector, matches: [] };
  }
  const res = await fetchProJson<{
    ok?: boolean;
    result?: { function?: Record<string, Array<{ name?: string }>> };
  }>(`https://api.openchain.xyz/signature-database/v1/lookup?function=${encodeURIComponent(selector)}`, undefined, 6_000);
  const arr = res?.result?.function?.[selector] ?? [];
  return {
    selector,
    matches: arr.map((x) => String(x.name ?? "")).filter(Boolean).slice(0, 8),
  };
}

/* ========================= 5. DEBRIDGE DLN LIVE CROSS-CHAIN BRIDGE QUOTE ========================= */

export type BridgeQuoteSummary = {
  provider: "deBridge DLN";
  srcChain: string;
  dstChain: string;
  srcSymbol: string;
  dstSymbol: string;
  amountInUi: number;
  estimatedOutUi: number;
  approximateUsdValue: number;
  fixedFeeUi: string;
  estimatedSeconds: number;
  fetchedAt: string;
};

const DEBRIDGE_CHAIN_MAP: Record<"solana" | "base" | "bsc" | "ethereum", { id: number; nativeAddr: string; decimals: number; symbol: string }> = {
  solana: { id: 7565164, nativeAddr: "11111111111111111111111111111111", decimals: 9, symbol: "SOL" },
  base: { id: 8453, nativeAddr: "0x0000000000000000000000000000000000000000", decimals: 18, symbol: "ETH" },
  bsc: { id: 56, nativeAddr: "0x0000000000000000000000000000000000000000", decimals: 18, symbol: "BNB" },
  ethereum: { id: 1, nativeAddr: "0x0000000000000000000000000000000000000000", decimals: 18, symbol: "ETH" },
};

export async function fetchDebridgeLiveQuote(params: {
  srcChain: "solana" | "base" | "bsc" | "ethereum";
  dstChain: "solana" | "base" | "bsc" | "ethereum";
  amountIn: number;
}): Promise<BridgeQuoteSummary | null> {
  if (params.srcChain === params.dstChain) return null;
  const src = DEBRIDGE_CHAIN_MAP[params.srcChain];
  const dst = DEBRIDGE_CHAIN_MAP[params.dstChain];
  const rawIn = BigInt(Math.max(1, Math.round(params.amountIn * 10 ** Math.min(9, src.decimals)))) *
    (src.decimals > 9 ? 10n ** BigInt(src.decimals - 9) : 1n);

  const url =
    `https://dln.debridge.finance/v1.0/dln/order/quote` +
    `?srcChainId=${src.id}` +
    `&srcChainTokenIn=${encodeURIComponent(src.nativeAddr)}` +
    `&srcChainTokenInAmount=${rawIn.toString()}` +
    `&dstChainId=${dst.id}` +
    `&dstChainTokenOut=${encodeURIComponent(dst.nativeAddr)}` +
    `&dstChainTokenOutAmount=auto`;

  const res = await fetchProJson<Record<string, any>>(url, undefined, 8_500);
  const est = res?.estimation;
  if (!est?.dstChainTokenOut?.amount) return null;

  const outDec = Number(est.dstChainTokenOut.decimals ?? dst.decimals) || dst.decimals;
  const outUi = Number(est.dstChainTokenOut.amount) / 10 ** outDec;
  const usdVal = Number(est.dstChainTokenOut.approximateUsdValue ?? est.srcChainTokenIn?.approximateUsdValue ?? 0) || 0;
  const fixedFeeRaw = res?.fixFee ? Number(res.fixFee) / 10 ** src.decimals : 0;

  return {
    provider: "deBridge DLN",
    srcChain: params.srcChain.toUpperCase(),
    dstChain: params.dstChain.toUpperCase(),
    srcSymbol: src.symbol,
    dstSymbol: dst.symbol,
    amountInUi: params.amountIn,
    estimatedOutUi: outUi,
    approximateUsdValue: usdVal,
    fixedFeeUi: `${fixedFeeRaw.toFixed(5)} ${src.symbol}`,
    estimatedSeconds: Number(res?.order?.approximateFulfillmentDelay ?? 15) || 15,
    fetchedAt: new Date().toISOString(),
  };
}

/* ========================= 6. HYPERLIQUID ACCOUNT, FUNDING ARB & HLP VAULT ========================= */

export type HyperliquidProExtras = {
  topPositiveFunding: Array<{ coin: string; fundingHourlyPct: number; fundingAnnualizedPct: number; markPx: number; spreadPct: number }>;
  topNegativeFunding: Array<{ coin: string; fundingHourlyPct: number; fundingAnnualizedPct: number; markPx: number; spreadPct: number }>;
  oracleSpreadAlerts: Array<{ coin: string; markPx: number; oraclePx: number; spreadPct: number }>;
  hlpVault: { name: string; aprPct: number | null; followersCount: number; tvlUsd: number | null } | null;
  fetchedAt: string;
};

export async function fetchHyperliquidProExtras(): Promise<HyperliquidProExtras> {
  return getOrLoad<HyperliquidProExtras>(
    "trences:hl-pro-extras",
    "v1",
    30_000,
    async () => {
      const [perps, vaultRes] = await Promise.all([
        fetchHyperliquidPerpetuals(),
        fetchProJson<Record<string, any>>(
          "https://api.hyperliquid.xyz/info",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "vaultDetails",
              vaultAddress: "0xdfc24b077bc1425ad1dea75bcb6f8158e10df303",
            }),
          },
          6_000,
        ),
      ]);

      const enriched = perps.markets.map((m) => ({
        coin: m.coin,
        fundingHourlyPct: m.fundingHourlyPct,
        fundingAnnualizedPct: m.fundingAnnualizedPct,
        markPx: m.markPx,
        oraclePx: m.oraclePx,
        spreadPct: m.oraclePx > 0 ? ((m.markPx - m.oraclePx) / m.oraclePx) * 100 : 0,
      }));

      const topPositiveFunding = [...enriched]
        .sort((a, b) => b.fundingAnnualizedPct - a.fundingAnnualizedPct)
        .slice(0, 8);
      const topNegativeFunding = [...enriched]
        .sort((a, b) => a.fundingAnnualizedPct - b.fundingAnnualizedPct)
        .slice(0, 8);
      const oracleSpreadAlerts = enriched
        .filter((e) => Math.abs(e.spreadPct) >= 0.35)
        .sort((a, b) => Math.abs(b.spreadPct) - Math.abs(a.spreadPct))
        .slice(0, 8);

      const hlpVault = vaultRes?.name
        ? {
            name: String(vaultRes.name),
            aprPct: typeof vaultRes.apr === "number" ? Number((vaultRes.apr * 100).toFixed(2)) : null,
            followersCount: Array.isArray(vaultRes.followers) ? vaultRes.followers.length : 0,
            tvlUsd:
              Array.isArray(vaultRes.portfolio) && vaultRes.portfolio[0]?.[1]?.accountValueHistory?.length
                ? Number(vaultRes.portfolio[0][1].accountValueHistory.at(-1)?.[1] ?? 0) || null
                : null,
          }
        : null;

      return {
        topPositiveFunding,
        topNegativeFunding,
        oracleSpreadAlerts,
        hlpVault,
        fetchedAt: new Date().toISOString(),
      };
    },
    { staleTtlMs: 120_000, sharedL2: false },
  );
}

export async function fetchHyperliquidClearinghouse(evmAddress: string): Promise<{
  accountValueUsd: number;
  totalMarginUsedUsd: number;
  withdrawableUsd: number;
  positions: Array<{ coin: string; size: number; entryPx: number; unrealizedPnlUsd: number; leverage: number }>;
} | null> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(evmAddress.trim())) return null;
  const res = await fetchProJson<Record<string, any>>(
    "https://api.hyperliquid.xyz/info",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "clearinghouseState", user: evmAddress.trim() }),
    },
    6_500,
  );
  if (!res?.marginSummary) return null;
  const ms = res.marginSummary;
  const positions = (Array.isArray(res.assetPositions) ? res.assetPositions : [])
    .map((ap: any) => ap?.position)
    .filter((p: any) => p && Number(p.szi ?? 0) !== 0)
    .map((p: any) => ({
      coin: String(p.coin ?? ""),
      size: Number(p.szi ?? 0),
      entryPx: Number(p.entryPx ?? 0),
      unrealizedPnlUsd: Number(p.unrealizedPnl ?? 0),
      leverage: Number(p.leverage?.value ?? 1),
    }));

  return {
    accountValueUsd: Number(ms.accountValue ?? 0) || 0,
    totalMarginUsedUsd: Number(ms.totalMarginUsed ?? 0) || 0,
    withdrawableUsd: Number(res.withdrawable ?? 0) || 0,
    positions,
  };
}

/* ========================= 7. UPSTREAM HEALTH MATRIX & PMK 68/2022 TAX ========================= */

export type UpstreamHealthRow = {
  name: string;
  category: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
};

export async function fetchWeb3UpstreamHealthMatrix(): Promise<{
  providers: UpstreamHealthRow[];
  optionalEnterpriseKeys: Array<{ envVar: string; label: string; configured: boolean; unlocks: string }>;
  checkedAt: string;
}> {
  const checks: Array<{ name: string; category: string; url: string; init?: RequestInit }> = [
    { name: "Solana Mainnet RPC", category: "Solana RPC", url: "https://api.mainnet-beta.solana.com", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }) } },
    { name: "PublicNode Solana Fallback", category: "Solana RPC", url: "https://solana-rpc.publicnode.com", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot", params: [] }) } },
    { name: "Jupiter Price v3", category: "DEX & Oracle", url: `https://lite-api.jup.ag/price/v3?ids=${SOL_NATIVE_MINT}` },
    { name: "Jito Block Engine", category: "MEV & Bundles", url: "https://mainnet.block-engine.jito.wtf/api/v1/bundles", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTipAccounts", params: [] }) } },
    { name: "DexScreener API", category: "Market Indexer", url: "https://api.dexscreener.com/token-boosts/top/v1" },
    { name: "GeckoTerminal v2", category: "OHLCV & Tape", url: "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1", init: { headers: { Accept: "application/json;version=20230203" } } },
    { name: "RugCheck v1", category: "Anti-Rug Intel", url: "https://api.rugcheck.xyz/v1/stats/verified" },
    { name: "Hyperliquid Info API", category: "Perpetuals CLOB", url: "https://api.hyperliquid.xyz/info", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "allMids" }) } },
    { name: "DeFiLlama Yields", category: "DeFi Staking", url: "https://yields.llama.fi/pools" },
    { name: "deBridge DLN", category: "Cross-Chain", url: "https://dln.debridge.finance/v1.0/dln/order/quote?srcChainId=7565164&srcChainTokenIn=11111111111111111111111111111111&srcChainTokenInAmount=1000000000&dstChainId=8453&dstChainTokenOut=0x0000000000000000000000000000000000000000&dstChainTokenOutAmount=auto" },
    { name: "Base Mainnet RPC", category: "EVM RPC", url: "https://mainnet.base.org", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) } },
    { name: "OpenChain 4-Byte", category: "EVM Security", url: "https://api.openchain.xyz/signature-database/v1/lookup?function=0x095ea7b3" },
  ];

  const providers = await Promise.all(
    checks.map(async (c) => {
      const t0 = Date.now();
      const data = await fetchProJson<unknown>(c.url, c.init, 5_500);
      const ms = Date.now() - t0;
      return {
        name: c.name,
        category: c.category,
        ok: data !== null,
        latencyMs: ms,
        detail: data !== null ? `HTTP 200 (${ms} ms)` : "Timeout / Degraded",
      };
    }),
  );

  const optionalEnterpriseKeys = [
    {
      envVar: "HELIUS_RPC_URL",
      label: "Helius Private RPC & LaserStream Geyser",
      configured: Boolean(process.env["HELIUS_RPC_URL"]?.trim().startsWith("https://")),
      unlocks: "Sub-detik Geyser gRPC, SWQoS Sender, & kuota RPC privat tinggi (W3-053/W3-057/W3-060)",
    },
    {
      envVar: "JUPITER_API_KEY",
      label: "Jupiter Ultra Swap V2 & Trigger V2",
      configured: Boolean(process.env["JUPITER_API_KEY"]?.trim()),
      unlocks: "Vaulted Limit / Auto TP-SL / DCA Trigger API V2 (W3-101/W3-106..W3-109)",
    },
    {
      envVar: "TURNKEY_ORGANIZATION_ID",
      label: "Turnkey / Privy TEE Hardware Enclave",
      configured: Boolean(process.env["TURNKEY_ORGANIZATION_ID"]?.trim() || process.env["PRIVY_APP_ID"]?.trim()),
      unlocks: "1-klik Hardware Enclave signing non-custodial tanpa popup (W3-008/W3-009)",
    },
    {
      envVar: "BLOWFISH_API_KEY",
      label: "Blowfish / Blockaid TX Firewall",
      configured: Boolean(process.env["BLOWFISH_API_KEY"]?.trim()),
      unlocks: "Pemindaian drainer komersial tambahan di luar simulasi RPC native (W3-161)",
    },
  ];

  return { providers, optionalEnterpriseKeys, checkedAt: new Date().toISOString() };
}

/** Statutory Indonesian Crypto Tax Estimator (PMK 68/2022) */
export function computeIndonesiaCryptoTaxSummary(trades: Array<{
  mode: string;
  status: string;
  size_idr: number;
  realized_pnl_idr: number;
}>) {
  const realTrades = trades.filter((t) => t.mode === "real" || t.mode === "real_logged");
  const paperTrades = trades.filter((t) => t.mode === "paper");
  const realVolumeIdr = realTrades.reduce((s, t) => s + Math.max(0, t.size_idr), 0);
  const realNetPnlIdr = realTrades
    .filter((t) => t.status !== "open")
    .reduce((s, t) => s + t.realized_pnl_idr, 0);

  // PMK 68/2022: non-Bappebti / DeFi / global DEX rate = PPh Final 0.2% + PPN 0.22%
  const estPphFinalNonBappebtiIdr = Math.round(realVolumeIdr * 0.002);
  const estPpnNonBappebtiIdr = Math.round(realVolumeIdr * 0.0022);
  const estPphFinalBappebtiIdr = Math.round(realVolumeIdr * 0.001);
  const estPpnBappebtiIdr = Math.round(realVolumeIdr * 0.0011);

  return {
    realTradeCount: realTrades.length,
    paperTradeCount: paperTrades.length,
    realVolumeIdr,
    realNetPnlIdr,
    estPphFinalNonBappebtiIdr,
    estPpnNonBappebtiIdr,
    estTotalTaxDeFiIdr: estPphFinalNonBappebtiIdr + estPpnNonBappebtiIdr,
    estTotalTaxBappebtiIdr: estPphFinalBappebtiIdr + estPpnBappebtiIdr,
  };
}
