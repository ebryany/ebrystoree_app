import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { SOL_NATIVE_MINT, assertAllowedWeb3Url } from "../owner-finance-web3.server";
import {
  WEB3_400_ALL_FEATURES,
  WEB3_400_COUNTS,
  WEB3_400_DOMAINS,
} from "../trences-web3-400-registry";
import {
  MAX_PRIORITY_OR_JITO_FEE_SOL,
  MAX_SINGLE_SWAP_SOL,
  SOLANA_RENT_EXEMPT_BUFFER_SOL,
  createSiwsChallenge,
  decodeBase58,
  decodeSolanaProgramError,
  verifySiwsOwnershipProof,
} from "../trences-web3-exec.server";
import {
  checkSpoofedSolanaTicker,
  computeIndonesiaCryptoTaxSummary,
} from "../trences-web3-pro.server";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function encodeBase58(bytes: Uint8Array): string {
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

describe("TRENCES Web3 Fase 1: Non-Custodial Real Mainnet Core Security & Crypto", () => {
  it("decodes canonical Solana Base58 addresses to exact 32 bytes and rejects invalid Base58 chars", () => {
    const raw = decodeBase58(SOL_NATIVE_MINT);
    expect(raw.length).toBe(32);
    expect(() => decodeBase58("0OIlINVALID")).toThrow();
    expect(() => decodeBase58("")).toThrow();
  });

  it("performs real Ed25519 SIWS challenge + signature verification and fails closed on tampering", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const spkiDer = publicKey.export({ format: "der", type: "spki" });
    // Last 32 bytes of RFC 8410 Ed25519 SPKI DER are the raw 32-byte public key
    const rawPub32 = new Uint8Array(spkiDer.subarray(spkiDer.length - 32));
    const solWalletAddress = encodeBase58(rawPub32);

    const userId = "00000000-0000-4000-8000-000000000001";
    const challenge = createSiwsChallenge(solWalletAddress, userId);
    expect(challenge.domain).toBe("trences-system.ebrystore.my.id");
    expect(challenge.message).toContain(solWalletAddress);

    const sigBytes = cryptoSign(null, Buffer.from(challenge.message, "utf8"), privateKey);
    const sigBase64 = sigBytes.toString("base64");

    // 1) Valid cryptographic proof MUST pass
    const okRes = verifySiwsOwnershipProof({
      walletAddress: solWalletAddress,
      userId,
      challengeToken: challenge.challengeToken,
      signatureBase64: sigBase64,
    });
    expect(okRes.ok).toBe(true);

    // 2) Wrong userId MUST fail closed
    const wrongUser = verifySiwsOwnershipProof({
      walletAddress: solWalletAddress,
      userId: "00000000-0000-4000-8000-000000000002",
      challengeToken: challenge.challengeToken,
      signatureBase64: sigBase64,
    });
    expect(wrongUser.ok).toBe(false);

    // 3) Tampered signature byte MUST fail closed
    const badSigBytes = Buffer.from(sigBytes);
    badSigBytes[0] ^= 0xff;
    const badSig = verifySiwsOwnershipProof({
      walletAddress: solWalletAddress,
      userId,
      challengeToken: challenge.challengeToken,
      signatureBase64: badSigBytes.toString("base64"),
    });
    expect(badSig.ok).toBe(false);

    // 4) Tampered HMAC token MUST fail closed
    const badToken = verifySiwsOwnershipProof({
      walletAddress: solWalletAddress,
      userId,
      challengeToken: `${challenge.challengeToken}x`,
      signatureBase64: sigBase64,
    });
    expect(badToken.ok).toBe(false);
  });

  it("decodes Solana/Pump.fun/Jupiter program errors into actionable Indonesian guidance", () => {
    expect(decodeSolanaProgramError({ InstructionError: [2, { Custom: 6001 }] })).toContain("6001");
    expect(decodeSolanaProgramError("BondingCurveComplete 6005")).toContain("6005");
    expect(decodeSolanaProgramError("custom program error: 0x1")).toContain("Saldo SOL atau token SPL");
    expect(decodeSolanaProgramError("AccountFrozen 0x11")).toContain("0x11");
    expect(decodeSolanaProgramError("Blockhash not found")).toContain("Blockhash");
  });

  it("enforces safe Web3 execution constants & HTTPS host allowlist for PumpPortal & fallback RPC", () => {
    expect(SOLANA_RENT_EXEMPT_BUFFER_SOL).toBeGreaterThanOrEqual(0.01);
    expect(MAX_PRIORITY_OR_JITO_FEE_SOL).toBeLessThanOrEqual(0.01);
    expect(MAX_SINGLE_SWAP_SOL).toBeLessThanOrEqual(25);

    expect(assertAllowedWeb3Url("https://pumpportal.fun/api/trade-local").hostname).toBe("pumpportal.fun");
    expect(assertAllowedWeb3Url("https://solana-rpc.publicnode.com").hostname).toBe("solana-rpc.publicnode.com");
    expect(() => assertAllowedWeb3Url("http://pumpportal.fun/api/trade-local")).toThrow();
    expect(() => assertAllowedWeb3Url("https://127.0.0.1:8899")).toThrow();
  });

  it("wires all 6 Fase 1 real-execution server functions and keeps zero private keys & zero AI slop", () => {
    const serverFns = readFileSync(resolve(process.cwd(), "src/lib/trences.functions.ts"), "utf8");
    const fase1Fns = [
      "createTrencesSiwsChallengeFn",
      "verifyTrencesSiwsSignatureFn",
      "getTrencesRealWalletHoldingsFn",
      "buildTrencesRealSwapTxFn",
      "broadcastTrencesSignedTxFn",
      "getTrencesTxConfirmationFn",
    ];
    for (const name of fase1Fns) {
      expect(serverFns).toContain(`export const ${name} = createServerFn`);
    }

    const newFiles = [
      "src/lib/trences-web3-exec.server.ts",
      "src/components/trences/wallet-provider.tsx",
      "src/components/trences/ohlcv-chart.tsx",
    ];
    for (const rel of newFiles) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src).not.toContain("SOL_IDR_EST");
      expect(src).not.toContain("\u2014");
      expect(src).not.toContain("Sparkles");
      expect(src).not.toContain("\u26a1");
      expect(src).not.toContain("seed_phrase");
      expect(src).not.toContain("mnemonic");
    }
  });

  it("registers exact 400 unique Web3 architecture features (W3-001..W3-400) across 16 domains with honest statuses", () => {
    expect(WEB3_400_DOMAINS).toHaveLength(16);
    expect(WEB3_400_ALL_FEATURES).toHaveLength(400);
    expect(WEB3_400_COUNTS.total).toBe(400);
    expect(
      WEB3_400_COUNTS.liveActive +
        WEB3_400_COUNTS.walletSignReady +
        WEB3_400_COUNTS.envKeyOptional,
    ).toBe(400);
    expect(WEB3_400_COUNTS.liveActive).toBeGreaterThanOrEqual(340);

    const ids = new Set(WEB3_400_ALL_FEATURES.map((f) => f.id));
    expect(ids.size).toBe(400);
    expect(ids.has("W3-001")).toBe(true);
    expect(ids.has("W3-400")).toBe(true);
    for (const d of WEB3_400_DOMAINS) {
      expect(d.features).toHaveLength(25);
    }
  });

  it("detects spoofed Solana tickers and computes exact PMK 68/2022 Indonesian crypto tax", () => {
    expect(checkSpoofedSolanaTicker("SOL", SOL_NATIVE_MINT).isSpoofed).toBe(false);
    expect(
      checkSpoofedSolanaTicker("USDC", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").isSpoofed,
    ).toBe(false);
    const spoofUsdc = checkSpoofedSolanaTicker("USDC", "11111111111111111111111111111111");
    expect(spoofUsdc.isSpoofed).toBe(true);
    expect(spoofUsdc.canonicalMint).toBe("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

    const tax = computeIndonesiaCryptoTaxSummary([
      { mode: "real", status: "closed_tp", size_idr: 1_000_000, realized_pnl_idr: 250_000 },
      { mode: "real_logged", status: "open", size_idr: 500_000, realized_pnl_idr: 0 },
      { mode: "paper", status: "closed_tp", size_idr: 10_000_000, realized_pnl_idr: 5_000_000 },
    ]);
    expect(tax.realTradeCount).toBe(2);
    expect(tax.paperTradeCount).toBe(1);
    expect(tax.realVolumeIdr).toBe(1_500_000);
    expect(tax.estPphFinalNonBappebtiIdr).toBe(3_000);
    expect(tax.estPpnNonBappebtiIdr).toBe(3_300);
    expect(tax.estTotalTaxDeFiIdr).toBe(6_300);
  });

  it("allows verified Pro Web3 HTTPS upstreams and blocks SSRF private/HTTP hosts", () => {
    const allowedUrls = [
      "https://dln.debridge.finance/v1.0/dln/order/quote",
      "https://api.openchain.xyz/signature-database/v1/lookup",
      "https://mainnet.block-engine.jito.wtf/api/v1/bundles",
      "https://ethereum-rpc.publicnode.com",
      "https://bsc-rpc.publicnode.com",
      "https://mainnet.base.org",
    ];
    for (const u of allowedUrls) {
      expect(assertAllowedWeb3Url(u).protocol).toBe("https:");
    }
    expect(() => assertAllowedWeb3Url("https://169.254.169.254/latest/meta-data/")).toThrow();
    expect(() => assertAllowedWeb3Url("https://localhost:3000/api")).toThrow();
    expect(() => assertAllowedWeb3Url("https://evil.example.com/rpc")).toThrow();
  });

  it("wires all 10 Pro Web3 server functions and enforces Teras Light/Dark theme purity (0 dark leaks, 0 AI slop)", () => {
    const serverFns = readFileSync(resolve(process.cwd(), "src/lib/trences.functions.ts"), "utf8");
    const proFns = [
      "getTrencesJitoEngineFn",
      "getTrencesParsedWalletIntelFn",
      "runTrencesSyntheticHoneypotFn",
      "getTrencesStakingAndPegFn",
      "getTrencesEvmOverviewFn",
      "decodeTrencesEvmCalldataFn",
      "getTrencesBridgeQuoteFn",
      "getTrencesHyperliquidProFn",
      "getTrencesUpstreamHealthFn",
      "runTrencesAiCopilotBriefFn",
    ];
    for (const name of proFns) {
      expect(serverFns).toContain(`export const ${name} = createServerFn`);
    }

    const uiFiles = [
      "src/routes/as/trences/route.tsx",
      "src/routes/as/trences/index.tsx",
      "src/routes/as/trences/discover.tsx",
      "src/routes/as/trences/sniper.tsx",
      "src/routes/as/trences/trackers.tsx",
      "src/routes/as/trences/perpetuals.tsx",
      "src/routes/as/trences/yield.tsx",
      "src/routes/as/trences/vision.tsx",
      "src/routes/as/trences/bridge.tsx",
      "src/routes/as/trences/portfolio.tsx",
      "src/routes/as/trences/architecture.tsx",
      "src/components/trences/trences.css",
      "src/components/trences/trences-context.tsx",
      "src/components/trences/token-terminal-drawer.tsx",
      "src/components/trences/wallet-provider.tsx",
      "src/components/trences/evm-wallet-provider.tsx",
      "src/components/trences/ohlcv-chart.tsx",
    ];

    for (const rel of uiFiles) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      // Zero legacy dark-only hex leaks so Teras Light mode stays spotless
      expect(src, `${rel} must not hardcode #0b0e14`).not.toContain("#0b0e14");
      expect(src, `${rel} must not hardcode #090c12`).not.toContain("#090c12");
      expect(src, `${rel} must not hardcode #8ab4ff`).not.toContain("#8ab4ff");
      expect(src, `${rel} must not hardcode #293245`).not.toContain("#293245");
      expect(src, `${rel} must not hardcode #060911`).not.toContain("#060911");
      expect(src, `${rel} must not hardcode #090b10`).not.toContain("#090b10");
      // Zero AI slop or hardcoded FX prices
      expect(src, `${rel} must not contain SOL_IDR_EST`).not.toContain("SOL_IDR_EST");
      expect(src, `${rel} must not contain em-dash`).not.toContain("\u2014");
      expect(src, `${rel} must not contain Sparkles`).not.toContain("Sparkles");
      expect(src, `${rel} must not contain lightning emoji`).not.toContain("\u26a1");
      expect(src, `${rel} must not contain rocket emoji`).not.toContain("\ud83d\ude80");
      expect(src, `${rel} must not contain fire emoji`).not.toContain("\ud83d\udd25");
      // Unslop + Antislop typography & motion purity
      expect(src, `${rel} must not use font-extrabold`).not.toContain("font-extrabold");
      expect(src, `${rel} must not use font-black`).not.toContain("font-black");
      expect(src, `${rel} must not use uppercase tracking-*`).not.toMatch(/uppercase\s+tracking-/);
      expect(src, `${rel} must not use transition-all`).not.toContain("transition-all");
      expect(src, `${rel} must not use animate-pulse`).not.toContain("animate-pulse");
    }

    const financeOsUiFiles = [
      "src/components/finance-os/finance-os.css",
      "src/components/finance-os/quick-add-dialog.tsx",
      "src/routes/as/finance-os/route.tsx",
      "src/routes/as/finance-os/index.tsx",
      "src/routes/as/finance-os/bisnis.tsx",
      "src/routes/as/finance-os/dompet.tsx",
      "src/routes/as/finance-os/transaksi.tsx",
      "src/routes/as/finance-os/investasi.tsx",
      "src/routes/as/finance-os/cfo.tsx",
    ];
    for (const rel of financeOsUiFiles) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src, `${rel} must not contain em-dash (R-02)`).not.toContain("\u2014");
      expect(src, `${rel} must not contain decorative arrows (R-08)`).not.toMatch(/[\u2192\u2197]/);
      expect(src, `${rel} must not use uppercase tracking-* (Unslop Type)`).not.toMatch(/uppercase\s+tracking-/);
      expect(src, `${rel} must not use font-extrabold`).not.toContain("font-extrabold");
      expect(src, `${rel} must not use transition-all`).not.toContain("transition-all");
      expect(src, `${rel} must not use animate-pulse`).not.toContain("animate-pulse");
    }
    // Finance OS R-10 Glassmorphism dose cap: strictly 1 blurred surface (fos-glass-topbar)
    const fosCss = readFileSync(resolve(process.cwd(), "src/components/finance-os/finance-os.css"), "utf8");
    expect((fosCss.match(/backdrop-filter:\s*saturate/g) ?? []).length).toBeLessThanOrEqual(2);
    expect(fosCss).toContain("cubic-bezier(0.22, 1, 0.36, 1)");
    // Trences Unslop single easing + Graphite dark mode + WCAG AA dark buy contrast
    const trnCss = readFileSync(resolve(process.cwd(), "src/components/trences/trences.css"), "utf8");
    expect(trnCss).toContain("cubic-bezier(0.22, 1, 0.36, 1)");
    expect(trnCss).toContain("--trn-buy-fg: #09140e");
    expect(trnCss).toContain("#19191b");
  });
});
