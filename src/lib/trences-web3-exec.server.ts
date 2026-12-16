/**
 * Non-Custodial Real Mainnet Web3 Execution, SIWS Ed25519 Verification,
 * Multi-RPC Failover, SPL/Token-2022 Holdings & Pre-Sign Simulation Engine (Server-only).
 *
 * Security Invariants (Zero-Trust & 100% Non-Custodial):
 * - ZERO private keys or seed phrases ever enter or leave this server.
 * - All external RPC & routing requests pass `assertAllowedWeb3Url` + `redirect: "error"`.
 * - Every unsigned transaction is simulated before signing and checked for dangerous instructions.
 * - Buy actions respect 100-Rule Anti-Rug hard-blocks & rent-exempt SOL buffer; Sell actions are never trapped.
 */
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from "node:crypto";

import { getCircuitBreaker } from "./circuit-breaker.server";
import {
  SOL_NATIVE_MINT,
  assertAllowedWeb3Url,
  inspectMemecoinOnChain,
  isValidTokenAddress,
} from "./owner-finance-web3.server";
import { fetchLiveJupiterPricesUsd } from "./trences-apis.server";

export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const SOLANA_RENT_EXEMPT_BUFFER_SOL = 0.01;
export const MAX_PRIORITY_OR_JITO_FEE_SOL = 0.01;
export const MAX_SINGLE_SWAP_SOL = 25;

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map<string, number>(
  Array.from(BASE58_ALPHABET).map((ch, idx) => [ch, idx]),
);
// RFC 8410 Ed25519 SubjectPublicKeyInfo (SPKI) ASN.1 DER prefix for 32-byte raw public key
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function decodeBase58(input: string): Uint8Array {
  const clean = input.trim();
  if (!clean) throw new Error("EMPTY_BASE58");
  const bytes: number[] = [0];
  for (let i = 0; i < clean.length; i++) {
    const val = BASE58_MAP.get(clean[i]);
    if (val === undefined) throw new Error("INVALID_BASE58_CHAR");
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let leadingZeros = 0;
  for (let i = 0; i < clean.length && clean[i] === "1"; i++) {
    leadingZeros += 1;
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[leadingZeros + i] = bytes[bytes.length - 1 - i];
  }
  return out;
}

/* ========================= 1. SIWS (SIGN-IN WITH SOLANA) ED25519 ========================= */

function getSiwsSecret(): string {
  return (
    process.env["ADMIN_PORTAL_HMAC_SECRET"]?.trim() ||
    process.env["SUPABASE_SERVICE_ROLE_KEY"]?.trim() ||
    "ebrystore-trences-siws-fallback-dev"
  );
}

export type SiwsChallengePayload = {
  domain: string;
  walletAddress: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  message: string;
  challengeToken: string;
};

export function createSiwsChallenge(walletAddress: string, userId: string): SiwsChallengePayload {
  if (!isValidTokenAddress("solana", walletAddress)) {
    throw new Error("INVALID_SOLANA_ADDRESS");
  }
  const domain = "trences-system.ebrystore.my.id";
  const nonce = randomBytes(16).toString("hex");
  const now = Date.now();
  const issuedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + 5 * 60_000).toISOString();
  const message = [
    `${domain} meminta bukti kepemilikan dompet Solana Anda (Non-Custodial, 0 Private Key).`,
    `Wallet: ${walletAddress}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expires At: ${expiresAt}`,
  ].join("\n");

  const body = Buffer.from(
    JSON.stringify({ domain, walletAddress, userId, nonce, issuedAt, expiresAt }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", getSiwsSecret()).update(body).digest("base64url");
  return {
    domain,
    walletAddress,
    nonce,
    issuedAt,
    expiresAt,
    message,
    challengeToken: `${body}.${sig}`,
  };
}

export function verifySiwsOwnershipProof(params: {
  walletAddress: string;
  userId: string;
  challengeToken: string;
  signatureBase64: string;
}): { ok: true; walletAddress: string; verifiedAt: string } | { ok: false; error: string } {
  const parts = params.challengeToken.split(".");
  if (parts.length !== 2) return { ok: false, error: "Token tantangan SIWS tidak valid." };
  const [body, providedMac] = parts;

  const expectedMac = createHmac("sha256", getSiwsSecret()).update(body).digest("base64url");
  const a = Buffer.from(providedMac, "utf8");
  const b = Buffer.from(expectedMac, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: "Integritas token SIWS gagal diverifikasi." };
  }

  let claims: {
    domain: string;
    walletAddress: string;
    userId: string;
    nonce: string;
    issuedAt: string;
    expiresAt: string;
  };
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, error: "Payload tantangan SIWS rusak." };
  }

  if (claims.domain !== "trences-system.ebrystore.my.id") {
    return { ok: false, error: "Domain SIWS tidak cocok." };
  }
  if (claims.userId !== params.userId || claims.walletAddress !== params.walletAddress) {
    return { ok: false, error: "Alamat dompet atau akun tidak cocok dengan tantangan SIWS." };
  }
  if (Date.now() > Date.parse(claims.expiresAt)) {
    return { ok: false, error: "Tantangan SIWS kedaluwarsa (>5 menit). Ulangi verifikasi." };
  }

  const canonicalMessage = [
    `${claims.domain} meminta bukti kepemilikan dompet Solana Anda (Non-Custodial, 0 Private Key).`,
    `Wallet: ${claims.walletAddress}`,
    `Nonce: ${claims.nonce}`,
    `Issued At: ${claims.issuedAt}`,
    `Expires At: ${claims.expiresAt}`,
  ].join("\n");

  try {
    const pubkeyBytes = decodeBase58(params.walletAddress);
    if (pubkeyBytes.length !== 32) {
      return { ok: false, error: "Panjang kunci publik Ed25519 tidak valid (harus 32 byte)." };
    }
    const sigBytes = Buffer.from(params.signatureBase64.trim(), "base64");
    if (sigBytes.length !== 64) {
      return { ok: false, error: "Panjang tanda tangan Ed25519 tidak valid (harus 64 byte)." };
    }
    const spkiDer = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(pubkeyBytes)]);
    const publicKeyObj = createPublicKey({ key: spkiDer, format: "der", type: "spki" });
    const valid = cryptoVerify(null, Buffer.from(canonicalMessage, "utf8"), publicKeyObj, sigBytes);
    if (!valid) {
      return { ok: false, error: "Tanda tangan kriptografis Ed25519 tidak cocok dengan alamat dompet." };
    }
    return { ok: true, walletAddress: params.walletAddress, verifiedAt: new Date().toISOString() };
  } catch {
    return { ok: false, error: "Gagal memverifikasi tanda tangan Ed25519 dompet." };
  }
}

/* ========================= 2. MULTI-RPC SOLANA FAILOVER POOL ========================= */

function getSolanaRpcPool(): Array<{ name: string; url: string }> {
  const pool: Array<{ name: string; url: string }> = [];
  const helius = process.env["HELIUS_RPC_URL"]?.trim();
  if (helius && helius.startsWith("https://mainnet.helius-rpc.com/")) {
    pool.push({ name: "helius", url: helius });
  }
  pool.push(
    { name: "solana-public", url: "https://api.mainnet-beta.solana.com" },
    { name: "publicnode", url: "https://solana-rpc.publicnode.com" },
  );
  return pool;
}

export async function callSolanaRpc<T>(
  method: string,
  params: unknown[],
  timeoutMs = 8_000,
): Promise<{ result: T; rpcSource: string } | { error: string; rpcCode?: number }> {
  const pool = getSolanaRpcPool();
  let lastErr = "Seluruh node RPC Solana tidak merespons.";

  for (const node of pool) {
    let parsed: URL;
    try {
      parsed = assertAllowedWeb3Url(node.url);
    } catch {
      continue;
    }
    const cb = getCircuitBreaker(`sol-rpc:${node.name}`, {
      failureThreshold: 4,
      openDurationMs: 20_000,
    });

    try {
      const payload = await cb.execute(async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(parsed.toString(), {
            method: "POST",
            redirect: "error",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
              "User-Agent": "EbrystoreTrencesWeb3/2.1",
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          });
          if (res.status === 429 || res.status >= 500) {
            throw new Error(`RPC_HTTP_${res.status}`);
          }
          if (!res.ok) {
            throw new Error(`RPC_HTTP_${res.status}`);
          }
          return (await res.json()) as {
            result?: T;
            error?: { code?: number; message?: string };
          };
        } finally {
          clearTimeout(timer);
        }
      }, timeoutMs + 500);

      if (payload?.error) {
        // Logical RPC error (e.g. invalid TX) -> do not retry on other nodes unless rate-limited
        if (payload.error.code === -32429 || /too many requests|rate limit/i.test(payload.error.message ?? "")) {
          lastErr = payload.error.message ?? "RPC rate-limited";
          continue;
        }
        return {
          error: payload.error.message ?? "RPC mengembalikan error.",
          rpcCode: payload.error.code,
        };
      }
      if (payload && "result" in payload) {
        return { result: payload.result as T, rpcSource: node.name };
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : "RPC timeout";
    }
  }

  return { error: lastErr };
}

/* ========================= 3. SOLANA ERROR DECODER & PRE-SIGN SIMULATOR ========================= */

export function decodeSolanaProgramError(errObj: unknown, logs: string[] = []): string {
  const joinedLogs = logs.join("\n");
  const rawStr = typeof errObj === "string" ? errObj : JSON.stringify(errObj ?? "");
  const combined = `${rawStr}\n${joinedLogs}`;

  if (/\b6001\b|0x1771|SlippageToleranceExceeded/i.test(combined)) {
    return "Slippage terlampaui (6001): harga bergerak melebihi toleransi slippage Anda. Coba requote atau naikkan slippage sedikit.";
  }
  if (/\b6002\b|0x1772|TooMuchSolRequired/i.test(combined)) {
    return "Kurva Pump.fun bergerak naik (6002): SOL maksimum tidak mencukupi untuk harga kurva terbaru. Ulangi quote.";
  }
  if (/\b6003\b|0x1773|TooLittleSolReceived/i.test(combined)) {
    return "Output SOL jual lebih kecil dari batas minimum (6003): coba ulangi quote atau sesuaikan slippage.";
  }
  if (/\b6005\b|0x1775|BondingCurveComplete/i.test(combined)) {
    return "Token sudah lulus migrasi dari kurva Pump.fun (6005): ganti rute ke Jupiter / PumpSwap (Auto).";
  }
  if (/InsufficientFunds|insufficient lamports|custom program error: 0x1\b/i.test(combined)) {
    return "Saldo SOL atau token SPL tidak mencukupi untuk nominal swap + biaya jaringan/rent ATA.";
  }
  if (/AccountFrozen|custom program error: 0x11\b/i.test(combined)) {
    return "Akun token dibekukan (AccountFrozen 0x11): freeze authority aktif, token tidak dapat ditransfer.";
  }
  if (/Blockhash not found|block height exceeded/i.test(combined)) {
    return "Blockhash transaksi kedaluwarsa (>60 detik). Klik muat ulang transaksi lalu tanda tangani ulang.";
  }
  if (/AccountNotFound|Attempt to debit an account but found no record/i.test(combined)) {
    return "Dompet belum memiliki saldo SOL on-chain untuk membayar biaya transaksi.";
  }
  return errObj ? `Transaksi gagal disimulasikan (${rawStr.slice(0, 140)}).` : "Simulasi transaksi berhasil.";
}

export type TxSimulationSummary = {
  ok: boolean;
  unitsConsumed: number | null;
  decodedError: string | null;
  dangerFlags: string[];
  logsPreview: string[];
  rpcSource: string | null;
};

export async function simulateSolanaTransactionBase64(
  txBase64: string,
  sigVerify: boolean,
): Promise<TxSimulationSummary> {
  const rpcRes = await callSolanaRpc<{
    value?: {
      err?: unknown;
      logs?: string[];
      unitsConsumed?: number;
    };
  }>("simulateTransaction", [
    txBase64,
    {
      encoding: "base64",
      sigVerify,
      replaceRecentBlockhash: !sigVerify,
      commitment: "confirmed",
    },
  ]);

  if ("error" in rpcRes) {
    return {
      ok: false,
      unitsConsumed: null,
      decodedError: `Simulasi RPC gagal: ${rpcRes.error}`,
      dangerFlags: [],
      logsPreview: [],
      rpcSource: null,
    };
  }

  const val = rpcRes.result?.value;
  const logs = Array.isArray(val?.logs) ? val.logs.map(String) : [];
  const dangerFlags: string[] = [];

  for (const line of logs) {
    if (/Instruction:\s*SetAuthority/i.test(line)) {
      dangerFlags.push("DANGEROUS_SET_AUTHORITY_INSTRUCTION");
    }
    if (/Instruction:\s*Assign\b/i.test(line)) {
      dangerFlags.push("DANGEROUS_ACCOUNT_ASSIGN_INSTRUCTION");
    }
  }

  const hasErr = Boolean(val?.err);
  return {
    ok: !hasErr && dangerFlags.length === 0,
    unitsConsumed: typeof val?.unitsConsumed === "number" ? val.unitsConsumed : null,
    decodedError: hasErr ? decodeSolanaProgramError(val?.err, logs) : null,
    dangerFlags: Array.from(new Set(dangerFlags)),
    logsPreview: logs.slice(0, 10),
    rpcSource: rpcRes.rpcSource,
  };
}

/* ========================= 4. REAL ON-CHAIN WALLET HOLDINGS & MINT DECODER ========================= */

export type RealSplHoldingRow = {
  mint: string;
  tokenAccount: string;
  tokenProgram: "spl" | "token-2022";
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  rawAmount: string;
  uiAmount: number;
  priceUsd: number;
  valueUsd: number;
  valueIdr: number;
  isFrozen: boolean;
  hasDelegate: boolean;
  isDust: boolean;
};

export type RealWalletHoldingsSnapshot = {
  walletAddress: string;
  rpcSource: string;
  solLamports: string;
  solBalance: number;
  solPriceUsd: number;
  solValueUsd: number;
  solValueIdr: number;
  totalPortfolioUsd: number;
  totalPortfolioIdr: number;
  rentBufferOk: boolean;
  emptyAtaCount: number;
  reclaimableRentSol: number;
  holdings: RealSplHoldingRow[];
  fetchedAt: string;
};

const KNOWN_SOL_MINTS: Record<string, { symbol: string; name: string }> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: "USDC", name: "USD Coin" },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: "USDT", name: "Tether USD" },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: "JitoSOL", name: "Jito Staked SOL" },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: "mSOL", name: "Marinade Staked SOL" },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: "JUP", name: "Jupiter" },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: "BONK", name: "Bonk" },
};

export async function fetchRealSolanaWalletHoldings(
  walletAddress: string,
  usdToIdr = 16_300,
): Promise<RealWalletHoldingsSnapshot | null> {
  if (!isValidTokenAddress("solana", walletAddress)) return null;

  const [balRes, splRes, t22Res] = await Promise.all([
    callSolanaRpc<{ value?: number }>("getBalance", [walletAddress, { commitment: "confirmed" }]),
    callSolanaRpc<{ value?: Array<{ pubkey?: string; account?: any }> }>("getTokenAccountsByOwner", [
      walletAddress,
      { programId: SPL_TOKEN_PROGRAM_ID },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]),
    callSolanaRpc<{ value?: Array<{ pubkey?: string; account?: any }> }>("getTokenAccountsByOwner", [
      walletAddress,
      { programId: TOKEN_2022_PROGRAM_ID },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]),
  ]);

  if ("error" in balRes) return null;

  const lamportsBig = BigInt(Math.max(0, Math.trunc(Number(balRes.result?.value ?? 0))));
  const solBalance = Number(lamportsBig) / 1e9;

  let emptyAtaCount = 0;
  const rawHoldings: Array<{
    mint: string;
    tokenAccount: string;
    tokenProgram: "spl" | "token-2022";
    decimals: number;
    rawAmount: string;
    uiAmount: number;
    isFrozen: boolean;
    hasDelegate: boolean;
  }> = [];

  const collect = (
    rows: Array<{ pubkey?: string; account?: any }> | undefined,
    program: "spl" | "token-2022",
  ) => {
    for (const item of Array.isArray(rows) ? rows : []) {
      const info = item?.account?.data?.parsed?.info;
      if (!info?.mint) continue;
      const rawAmtStr = String(info.tokenAmount?.amount ?? "0");
      const rawBig = BigInt(/^\d+$/.test(rawAmtStr) ? rawAmtStr : "0");
      if (rawBig === 0n) {
        emptyAtaCount += 1;
        continue;
      }
      const decimals = Number(info.tokenAmount?.decimals ?? 0) || 0;
      const uiAmount = Number(info.tokenAmount?.uiAmountString ?? info.tokenAmount?.uiAmount ?? 0) || 0;
      rawHoldings.push({
        mint: String(info.mint),
        tokenAccount: String(item.pubkey ?? ""),
        tokenProgram: program,
        decimals,
        rawAmount: rawAmtStr,
        uiAmount,
        isFrozen: String(info.state ?? "").toLowerCase() === "frozen",
        hasDelegate: Boolean(info.delegate),
      });
    }
  };

  if (!("error" in splRes)) collect(splRes.result?.value, "spl");
  if (!("error" in t22Res)) collect(t22Res.result?.value, "token-2022");

  const uniqueMints = Array.from(new Set(rawHoldings.map((h) => h.mint)));
  const priceMap = await fetchLiveJupiterPricesUsd([SOL_NATIVE_MINT, ...uniqueMints]);
  const solPriceUsd = priceMap[SOL_NATIVE_MINT] ?? 0;

  // Enrich unknown mints via DexScreener batch endpoint (max 30)
  const unknownMints = uniqueMints.filter((m) => !KNOWN_SOL_MINTS[m]).slice(0, 30);
  const metaMap = new Map<string, { symbol: string; name: string; imageUrl: string | null; priceUsd: number }>();
  if (unknownMints.length > 0) {
    try {
      const parsedUrl = assertAllowedWeb3Url(
        `https://api.dexscreener.com/tokens/v1/solana/${encodeURIComponent(unknownMints.join(","))}`,
      );
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 6_000);
      try {
        const dexRes = await fetch(parsedUrl.toString(), {
          redirect: "error",
          signal: controller.signal,
          headers: { Accept: "application/json", "User-Agent": "EbrystoreTrencesWeb3/2.1" },
        });
        if (dexRes.ok) {
          const pairs = (await dexRes.json()) as Array<Record<string, any>>;
          for (const p of Array.isArray(pairs) ? pairs : []) {
            const addr = String(p?.baseToken?.address ?? "");
            if (!addr || metaMap.has(addr)) continue;
            const img = typeof p?.info?.imageUrl === "string" && p.info.imageUrl.startsWith("https://")
              ? p.info.imageUrl
              : null;
            metaMap.set(addr, {
              symbol: String(p?.baseToken?.symbol ?? addr.slice(0, 5)).slice(0, 20),
              name: String(p?.baseToken?.name ?? "SPL Token").slice(0, 48),
              imageUrl: img,
              priceUsd: Number(p?.priceUsd ?? 0) || 0,
            });
          }
        }
      } finally {
        clearTimeout(t);
      }
    } catch {
      // Non-fatal: fallback to short mint symbol
    }
  }

  const holdings: RealSplHoldingRow[] = rawHoldings
    .map((h) => {
      const known = KNOWN_SOL_MINTS[h.mint];
      const dexMeta = metaMap.get(h.mint);
      const priceUsd = priceMap[h.mint] ?? dexMeta?.priceUsd ?? 0;
      const valueUsd = h.uiAmount * priceUsd;
      return {
        ...h,
        symbol: known?.symbol ?? dexMeta?.symbol ?? `${h.mint.slice(0, 4)}..`,
        name: known?.name ?? dexMeta?.name ?? "SPL Token",
        imageUrl: dexMeta?.imageUrl ?? null,
        priceUsd,
        valueUsd,
        valueIdr: Math.round(valueUsd * usdToIdr),
        isDust: valueUsd > 0 && valueUsd < 0.1,
      };
    })
    .sort((a, b) => b.valueUsd - a.valueUsd);

  const solValueUsd = solBalance * solPriceUsd;
  const tokensTotalUsd = holdings.reduce((s, h) => s + h.valueUsd, 0);
  const totalPortfolioUsd = solValueUsd + tokensTotalUsd;

  return {
    walletAddress,
    rpcSource: balRes.rpcSource,
    solLamports: lamportsBig.toString(),
    solBalance,
    solPriceUsd,
    solValueUsd,
    solValueIdr: Math.round(solValueUsd * usdToIdr),
    totalPortfolioUsd,
    totalPortfolioIdr: Math.round(totalPortfolioUsd * usdToIdr),
    rentBufferOk: solBalance >= SOLANA_RENT_EXEMPT_BUFFER_SOL,
    emptyAtaCount,
    reclaimableRentSol: Number((emptyAtaCount * 0.00203928).toFixed(5)),
    holdings,
    fetchedAt: new Date().toISOString(),
  };
}

export type MintOnChainInspection = {
  mint: string;
  tokenProgram: "spl" | "token-2022" | "unknown";
  decimals: number;
  supply: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  token2022Extensions: string[];
  hasPermanentDelegate: boolean;
  hasTransferHook: boolean;
  transferFeeBps: number;
};

export async function fetchSolanaMintOnChainInfo(mint: string): Promise<MintOnChainInspection | null> {
  if (!isValidTokenAddress("solana", mint)) return null;
  const res = await callSolanaRpc<{ value?: { owner?: string; data?: { parsed?: { info?: Record<string, any> } } } }>(
    "getAccountInfo",
    [mint, { encoding: "jsonParsed", commitment: "confirmed" }],
  );
  if ("error" in res || !res.result?.value) return null;
  const owner = String(res.result.value.owner ?? "");
  const info = res.result.value.data?.parsed?.info ?? {};
  const extensions = Array.isArray(info.extensions) ? info.extensions : [];
  const extNames = extensions.map((e: any) => String(e?.extension ?? "unknown"));
  let transferFeeBps = 0;
  for (const ext of extensions) {
    if (ext?.extension === "transferFeeConfig") {
      transferFeeBps = Number(ext?.state?.newerTransferFee?.transferFeeBasisPoints ?? 0) || 0;
    }
  }

  return {
    mint,
    tokenProgram:
      owner === TOKEN_2022_PROGRAM_ID
        ? "token-2022"
        : owner === SPL_TOKEN_PROGRAM_ID
          ? "spl"
          : "unknown",
    decimals: Number(info.decimals ?? 0) || 0,
    supply: String(info.supply ?? "0"),
    mintAuthority: typeof info.mintAuthority === "string" ? info.mintAuthority : null,
    freezeAuthority: typeof info.freezeAuthority === "string" ? info.freezeAuthority : null,
    token2022Extensions: extNames,
    hasPermanentDelegate: extNames.includes("permanentDelegate"),
    hasTransferHook: extNames.includes("transferHook"),
    transferFeeBps,
  };
}

/* ========================= 5. UNIFIED NON-CUSTODIAL UNSIGNED SWAP BUILDER ========================= */

export type BuiltRealSwapResult = {
  ok: true;
  venueUsed: "pumpportal" | "jupiter";
  side: "buy" | "sell";
  tokenMint: string;
  symbol: string;
  unsignedTxBase64: string;
  estimatedOutAmount: string | null;
  priceImpactPct: number | null;
  routeLabels: string[];
  simulation: TxSimulationSummary;
  mintInfo: MintOnChainInspection | null;
  quoteExpiresAt: string;
} | {
  ok: false;
  error: string;
};

export async function buildRealNonCustodialSwapTx(params: {
  walletAddress: string;
  side: "buy" | "sell";
  tokenMint: string;
  /** For buy: SOL amount (e.g. 0.1). For sell: percentage string like "50%" or raw token uiAmount */
  amountSol?: number;
  sellPercent?: number;
  slippageBps: number;
  priorityFeeSol: number;
  venue: "auto" | "pump" | "jupiter";
  realSwapLocked: boolean;
  riskLockReason: string | null;
}): Promise<BuiltRealSwapResult> {
  if (!isValidTokenAddress("solana", params.walletAddress)) {
    return { ok: false, error: "Alamat wallet Solana tidak valid." };
  }
  if (!isValidTokenAddress("solana", params.tokenMint)) {
    return { ok: false, error: "Contract Address (mint) Solana tidak valid." };
  }
  if (params.side === "buy" && params.realSwapLocked) {
    return {
      ok: false,
      error: params.riskLockReason ?? "Eksekusi Buy real dikunci oleh Finance OS Risk-Cap.",
    };
  }
  if (params.priorityFeeSol < 0 || params.priorityFeeSol > MAX_PRIORITY_OR_JITO_FEE_SOL) {
    return {
      ok: false,
      error: `Priority/Jito fee melebihi batas aman maksimal (${MAX_PRIORITY_OR_JITO_FEE_SOL} SOL).`,
    };
  }

  const slippageBps = Math.min(1500, Math.max(10, Math.round(params.slippageBps)));

  // Live on-chain Mint & Security Inspection (parallel)
  const [mintInfo, report, holdings] = await Promise.all([
    fetchSolanaMintOnChainInfo(params.tokenMint),
    inspectMemecoinOnChain("solana", params.tokenMint).catch(() => null),
    fetchRealSolanaWalletHoldings(params.walletAddress).catch(() => null),
  ]);

  if (params.side === "buy") {
    const buySol = Number(params.amountSol ?? 0);
    if (!Number.isFinite(buySol) || buySol <= 0 || buySol > MAX_SINGLE_SWAP_SOL) {
      return { ok: false, error: `Nominal Buy SOL harus antara 0.005 dan ${MAX_SINGLE_SWAP_SOL} SOL.` };
    }
    if (holdings && holdings.solBalance - buySol - params.priorityFeeSol < SOLANA_RENT_EXEMPT_BUFFER_SOL) {
      return {
        ok: false,
        error: `Saldo SOL (${holdings.solBalance.toFixed(4)} SOL) tidak cukup untuk menyisakan buffer rent & gas minimal ${SOLANA_RENT_EXEMPT_BUFFER_SOL} SOL.`,
      };
    }
    if (mintInfo?.hasPermanentDelegate) {
      return {
        ok: false,
        error: "DIBLOKIR TOKEN-2022: Kontrak memiliki ekstensi PermanentDelegate yang berisiko menarik paksa aset.",
      };
    }
    if (report?.antiRug.hardBlocked) {
      return {
        ok: false,
        error: `DIBLOKIR ANTI-RUG: ${report.antiRug.blockReasons.slice(0, 2).join(" | ")}`,
      };
    }
  }

  const tokenSymbol = report?.token.symbol ?? `${params.tokenMint.slice(0, 5)}`;
  const isBondingCurveStage =
    report?.token.stage === "new_pairs" ||
    report?.token.stage === "final_stretch" ||
    (report?.token.dexId ?? "").toLowerCase().includes("pump");
  const shouldTryPumpPortal =
    params.venue === "pump" || (params.venue === "auto" && isBondingCurveStage);

  let unsignedTxBase64: string | null = null;
  let venueUsed: "pumpportal" | "jupiter" = "jupiter";
  let estimatedOutAmount: string | null = null;
  let priceImpactPct: number | null = null;
  let routeLabels: string[] = [];

  // 1) Try PumpPortal Local Non-Custodial TX API (supports pre-migration bonding curve + PumpSwap)
  if (shouldTryPumpPortal) {
    try {
      const ppUrl = assertAllowedWeb3Url("https://pumpportal.fun/api/trade-local");
      const amountField =
        params.side === "buy"
          ? Number(params.amountSol ?? 0.1)
          : `${Math.min(100, Math.max(1, Math.round(params.sellPercent ?? 100)))}%`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9_000);
      try {
        const res = await fetch(ppUrl.toString(), {
          method: "POST",
          redirect: "error",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            publicKey: params.walletAddress,
            action: params.side,
            mint: params.tokenMint,
            denominatedInSol: params.side === "buy" ? "true" : "false",
            amount: amountField,
            slippage: Math.max(1, Math.round(slippageBps / 100)),
            priorityFee: Math.max(0.0001, params.priorityFeeSol),
            pool: "auto",
          }),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length > 64) {
            unsignedTxBase64 = buf.toString("base64");
            venueUsed = "pumpportal";
            routeLabels = [report?.token.stage === "migrated" ? "PumpSwap AMM" : "Pump.fun Bonding Curve"];
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall through cleanly to Jupiter if venue === "auto"
    }
  }

  // 2) Jupiter Swap v1 Non-Custodial Builder (migrated DEX / fallback)
  if (!unsignedTxBase64 && params.venue !== "pump") {
    let inputMint = SOL_NATIVE_MINT;
    let outputMint = params.tokenMint;
    let rawInputAmount = 0n;

    if (params.side === "buy") {
      rawInputAmount = BigInt(Math.max(1_000_000, Math.round((params.amountSol ?? 0.1) * 1e9)));
    } else {
      inputMint = params.tokenMint;
      outputMint = SOL_NATIVE_MINT;
      const held = holdings?.holdings.find((h) => h.mint === params.tokenMint);
      if (!held) {
        return {
          ok: false,
          error: "Saldo token SPL tidak ditemukan pada dompet Anda untuk dijual.",
        };
      }
      const heldRaw = BigInt(held.rawAmount);
      const pct = BigInt(Math.min(100, Math.max(1, Math.round(params.sellPercent ?? 100))));
      rawInputAmount = (heldRaw * pct) / 100n;
      if (rawInputAmount <= 0n) {
        return { ok: false, error: "Jumlah token yang akan dijual bernilai 0." };
      }
    }

    const quoteUrl = assertAllowedWeb3Url(
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${rawInputAmount.toString()}&slippageBps=${slippageBps}`,
    );
    const quoteRes = await fetch(quoteUrl.toString(), {
      redirect: "error",
      headers: { Accept: "application/json", "User-Agent": "EbrystoreTrencesWeb3/2.1" },
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);

    if (!quoteRes || !quoteRes.ok) {
      return {
        ok: false,
        error: "Jupiter tidak menemukan likuiditas DEX untuk token ini. Jika masih di kurva Pump.fun, pilih venue Pump.fun Curve.",
      };
    }
    const quoteJson = (await quoteRes.json()) as Record<string, any>;
    const impact = Math.abs(Number(quoteJson.priceImpactPct ?? 0)) * 100;
    if (params.side === "buy" && impact > 10) {
      return {
        ok: false,
        error: `DIBLOKIR PRICE IMPACT: Dampak harga ${impact.toFixed(2)}% terlalu ekstrem (>10%). Perkecil ukuran SOL Anda.`,
      };
    }

    const swapUrl = assertAllowedWeb3Url("https://lite-api.jup.ag/swap/v1/swap");
    const swapRes = await fetch(swapUrl.toString(), {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "EbrystoreTrencesWeb3/2.1",
      },
      body: JSON.stringify({
        quoteResponse: quoteJson,
        userPublicKey: params.walletAddress,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports:
          params.priorityFeeSol > 0 ? Math.round(params.priorityFeeSol * 1e9) : "auto",
      }),
      signal: AbortSignal.timeout(9_000),
    }).catch(() => null);

    if (!swapRes || !swapRes.ok) {
      return { ok: false, error: "Gagal merakit unsigned swap transaction dari Jupiter." };
    }
    const swapJson = (await swapRes.json()) as { swapTransaction?: string };
    if (!swapJson?.swapTransaction) {
      return { ok: false, error: "Payload unsigned transaction Jupiter kosong." };
    }

    unsignedTxBase64 = swapJson.swapTransaction;
    venueUsed = "jupiter";
    estimatedOutAmount = String(quoteJson.outAmount ?? "");
    priceImpactPct = impact;
    routeLabels = Array.isArray(quoteJson.routePlan)
      ? quoteJson.routePlan
          .map((p: any) => String(p?.swapInfo?.label ?? ""))
          .filter(Boolean)
          .slice(0, 5)
      : ["Jupiter Aggregator"];
  }

  if (!unsignedTxBase64) {
    return { ok: false, error: "Gagal merakit unsigned transaction dari rute Pump.fun maupun Jupiter." };
  }

  // Mandatory Pre-Sign RPC Simulation (W3-132, W3-134, W3-147)
  const simulation = await simulateSolanaTransactionBase64(unsignedTxBase64, false);
  if (simulation.dangerFlags.length > 0) {
    return {
      ok: false,
      error: `DIBLOKIR KEAMANAN: Simulasi mendeteksi instruksi berbahaya (${simulation.dangerFlags.join(", ")}).`,
    };
  }

  return {
    ok: true,
    venueUsed,
    side: params.side,
    tokenMint: params.tokenMint,
    symbol: tokenSymbol,
    unsignedTxBase64,
    estimatedOutAmount,
    priceImpactPct,
    routeLabels,
    simulation,
    mintInfo,
    quoteExpiresAt: new Date(Date.now() + 45_000).toISOString(),
  };
}

/* ========================= 6. BROADCAST SIGNED TX & CONFIRMATION WATCHER ========================= */

export async function broadcastSignedSolanaTx(signedTxBase64: string): Promise<
  | { ok: true; signature: string; rpcSource: string; solscanUrl: string }
  | { ok: false; error: string }
> {
  const clean = signedTxBase64.trim();
  if (clean.length < 100 || clean.length > 16_000) {
    return { ok: false, error: "Ukuran transaksi bertanda tangan tidak valid." };
  }

  // Verify signature & check for dangerous instructions before hitting mainnet broadcast
  const preCheck = await simulateSolanaTransactionBase64(clean, true);
  if (preCheck.dangerFlags.length > 0) {
    return {
      ok: false,
      error: `Broadcast diblokir keamanan: ${preCheck.dangerFlags.join(", ")}.`,
    };
  }

  const rpcRes = await callSolanaRpc<string>("sendTransaction", [
    clean,
    {
      encoding: "base64",
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 3,
    },
  ]);

  if ("error" in rpcRes) {
    return { ok: false, error: decodeSolanaProgramError(rpcRes.error) };
  }

  const signature = String(rpcRes.result ?? "").trim();
  if (!signature) {
    return { ok: false, error: "Node RPC tidak mengembalikan TX signature." };
  }

  return {
    ok: true,
    signature,
    rpcSource: rpcRes.rpcSource,
    solscanUrl: `https://solscan.io/tx/${encodeURIComponent(signature)}`,
  };
}

export async function fetchSolanaTxConfirmation(signature: string): Promise<{
  signature: string;
  status: "not_found" | "processed" | "confirmed" | "finalized" | "failed";
  slot: number | null;
  decodedError: string | null;
  solscanUrl: string;
}> {
  const solscanUrl = `https://solscan.io/tx/${encodeURIComponent(signature)}`;
  const rpcRes = await callSolanaRpc<{
    value?: Array<{
      slot?: number;
      err?: unknown;
      confirmationStatus?: "processed" | "confirmed" | "finalized" | null;
    } | null>;
  }>("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]);

  if ("error" in rpcRes) {
    return { signature, status: "not_found", slot: null, decodedError: null, solscanUrl };
  }

  const st = rpcRes.result?.value?.[0];
  if (!st) {
    return { signature, status: "not_found", slot: null, decodedError: null, solscanUrl };
  }
  if (st.err) {
    return {
      signature,
      status: "failed",
      slot: typeof st.slot === "number" ? st.slot : null,
      decodedError: decodeSolanaProgramError(st.err),
      solscanUrl,
    };
  }
  return {
    signature,
    status: st.confirmationStatus ?? "processed",
    slot: typeof st.slot === "number" ? st.slot : null,
    decodedError: null,
    solscanUrl,
  };
}
