import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { evaluateMemecoinAntiRug, type MemecoinSecurityTelemetry } from "../owner-finance-math";
import { assertAllowedWeb3Url, type PulseTokenRow } from "../owner-finance-web3.server";
import {
  SNIPER_100_CATALOG,
  SNIPER_100_MODULES,
  SNIPER_PRESETS,
  evaluateTokenAgainst100SniperRules,
} from "../trences-sniper-100";
import {
  PORTAL_HOSTS,
  computePortalHostRedirect,
  isTrustedPortalHandoffUrl,
} from "../portal-domains";

function makeCleanToken(): PulseTokenRow {
  return {
    chain: "solana",
    tokenAddress: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    pairAddress: "PairAddr1111111111111111111111111111111111",
    symbol: "CLEAN",
    name: "Clean Community Token",
    imageUrl: "https://cdn.dexscreener.com/clean.png",
    dexId: "pumpswap",
    stage: "migrated",
    bondingCurvePct: 100,
    priceUsd: 0.0025,
    marketCapUsd: 250_000,
    fdvUsd: 250_000,
    liquidityUsd: 48_000,
    volume5mUsd: 6_500,
    volume1hUsd: 55_000,
    volume24hUsd: 320_000,
    priceChange5mPct: 12.5,
    priceChange1hPct: 38.0,
    buys5m: 28,
    sells5m: 12,
    buys1h: 190,
    sells1h: 110,
    pairCreatedAtMs: Date.now() - 35 * 60_000,
    ageMinutes: 35,
    dexUrl: "https://dexscreener.com/solana/pair1",
    safety: null,
    telemetry: null,
  };
}

function makeCleanTelemetry(): MemecoinSecurityTelemetry {
  return {
    isHoneypot: false,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    buyTaxPct: 0,
    sellTaxPct: 0,
    lpBurnedOrLockedPct: 98,
    top10HolderPct: 19.5,
    devHoldingPct: 0,
    bundlerPct: 4.0,
    insiderPct: 2.0,
    liquidityUsd: 48_000,
    hasHiddenOwnerOrProxy: false,
  };
}

describe("TRENCES 100-Feature Defensive Anti-Rug Pull Auto-Sniper & Split Portal Isolation", () => {
  it("contains EXACTLY 100 unique defensive sniper features (SN001–SN100) across 10 modules × 10 rules", () => {
    expect(SNIPER_100_MODULES).toHaveLength(10);
    expect(SNIPER_100_CATALOG).toHaveLength(100);

    const ids = new Set(SNIPER_100_CATALOG.map((r) => r.id));
    expect(ids.size).toBe(100);

    for (let i = 1; i <= 100; i++) {
      const expectedId = `SN${String(i).padStart(3, "0")}`;
      expect(ids.has(expectedId)).toBe(true);
    }

    for (const mod of SNIPER_100_MODULES) {
      const modRules = SNIPER_100_CATALOG.filter((r) => r.moduleId === mod.id);
      expect(modRules).toHaveLength(10);
    }

    // Strict ethical invariant: zero rug-pull execution / scam / wash-bot creation features
    const allText = SNIPER_100_CATALOG.map((r) => `${r.name} ${r.description}`).join(" ").toLowerCase();
    expect(allText).not.toContain("execute rug");
    expect(allText).not.toContain("create rug");
    expect(allText).not.toContain("drain lp");
  });

  it("approves clean graduated token in Shadow Paper Auto-Sniper with accurate TP1/TP2/TP3/SL plan", () => {
    const token = makeCleanToken();
    const telemetry = makeCleanTelemetry();
    const antiRug = evaluateMemecoinAntiRug(telemetry);

    const result = evaluateTokenAgainst100SniperRules({
      token,
      telemetry,
      antiRug,
      profile: SNIPER_PRESETS.ultra_safe_anti_rug,
      knownRuggerAddresses: [],
      openTokenAddresses: [],
      realSwapLocked: false,
    });

    expect(result.ruleResults).toHaveLength(100);
    expect(result.hardBlockCodes).toHaveLength(0);
    expect(result.decision).toBe("SNIPED_PAPER");
    expect(result.sniperScore).toBeGreaterThanOrEqual(85);
    expect(result.tpSlPlan.tp1PriceUsd).toBeCloseTo(0.005, 6); // +100%
    expect(result.tpSlPlan.slPriceUsd).toBeCloseTo(0.001875, 6); // -25%
  });

  it("hard-blocks honeypot, freeze authority, high bundler/top10, and known-rugger denylist (SN002/SN003/SN021/SN031)", () => {
    const token = makeCleanToken();
    const rugTelemetry: MemecoinSecurityTelemetry = {
      ...makeCleanTelemetry(),
      isHoneypot: true,
      freezeAuthorityActive: true,
      sellTaxPct: 45,
      top10HolderPct: 68,
      bundlerPct: 42,
    };
    const antiRug = evaluateMemecoinAntiRug(rugTelemetry);

    const res = evaluateTokenAgainst100SniperRules({
      token,
      telemetry: rugTelemetry,
      antiRug,
      profile: SNIPER_PRESETS.ultra_safe_anti_rug,
      knownRuggerAddresses: [token.tokenAddress],
    });

    expect(res.decision).toBe("BLOCKED_ANTI_RUG");
    expect(res.hardBlockCodes.some((c) => c.startsWith("SN002:"))).toBe(true);
    expect(res.hardBlockCodes.some((c) => c.startsWith("SN003:"))).toBe(true);
    expect(res.hardBlockCodes.some((c) => c.startsWith("SN021:"))).toBe(true);
    expect(res.hardBlockCodes.some((c) => c.startsWith("SN031:"))).toBe(true);
  });

  it("locks Guided Non-Custodial execution when Finance OS Risk-Cap is hit (SN092)", () => {
    const token = makeCleanToken();
    const telemetry = makeCleanTelemetry();
    const antiRug = evaluateMemecoinAntiRug(telemetry);

    const res = evaluateTokenAgainst100SniperRules({
      token,
      telemetry,
      antiRug,
      profile: SNIPER_PRESETS.balanced_migration,
      realSwapLocked: true,
      riskLockReason: "Batas rugi bulanan tercapai.",
    });

    expect(res.decision).toBe("LOCKED_RISK_CAP");
    expect(res.hardBlockCodes.some((c) => c.startsWith("SN092:"))).toBe(true);
  });

  it("isolates as-finance-system and trences-system as separate HTTPS trusted handoff origins", () => {
    expect(PORTAL_HOSTS.finance).toBe("as-finance-system.ebrystore.my.id");
    expect(PORTAL_HOSTS.trences).toBe("trences-system.ebrystore.my.id");

    expect(
      isTrustedPortalHandoffUrl("https://as-finance-system.ebrystore.my.id/as/portal-handoff?code=abc"),
    ).toBe(true);
    expect(
      isTrustedPortalHandoffUrl("https://trences-system.ebrystore.my.id/as/portal-handoff?code=abc"),
    ).toBe(true);
    expect(
      isTrustedPortalHandoffUrl("https://evil-trences-system.ebrystore.my.id/as/portal-handoff?code=abc"),
    ).toBe(false);

    expect(computePortalHostRedirect("as-finance-system.ebrystore.my.id", "/as/trences")).toBe(
      "https://trences-system.ebrystore.my.id/as/trences",
    );
    expect(computePortalHostRedirect("trences-system.ebrystore.my.id", "/as/finance-os")).toBe(
      "https://as-finance-system.ebrystore.my.id/as/finance-os",
    );
  });

  it("enforces FORCE RLS, REVOKE ALL, is_super_admin, and zero private keys in additive SQL migration", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "supabase/migrations/20261216160000_trences_sniper_100.sql"),
      "utf8",
    );
    expect(sql).toContain("owner_finance_private.sniper_profiles");
    expect(sql).toContain("owner_finance_private.sniper_executions");
    expect(sql).toContain("owner_finance_private.smart_wallet_trackers");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON TABLE owner_finance_private.sniper_profiles FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("IF _actor_id IS NULL OR NOT public.is_super_admin(_actor_id) THEN");
    expect(sql.toLowerCase()).not.toContain("private_key");
    expect(sql.toLowerCase()).not.toContain("seed_phrase");
    expect(sql.toLowerCase()).not.toContain("mnemonic");
  });

  it("permits verified zero-key live Web3 APIs over HTTPS and blocks SSRF / HTTP / untrusted hosts", () => {
    expect(assertAllowedWeb3Url("https://api.hyperliquid.xyz/info").hostname).toBe("api.hyperliquid.xyz");
    expect(assertAllowedWeb3Url("https://bundles.jito.wtf/api/v1/bundles/tip_floor").hostname).toBe("bundles.jito.wtf");
    expect(assertAllowedWeb3Url("https://yields.llama.fi/pools").hostname).toBe("yields.llama.fi");
    expect(assertAllowedWeb3Url("https://lite-api.jup.ag/price/v3?ids=So11111111111111111111111111111111111111112").hostname).toBe("lite-api.jup.ag");

    expect(() => assertAllowedWeb3Url("http://api.hyperliquid.xyz/info")).toThrow();
    expect(() => assertAllowedWeb3Url("https://169.254.169.254/latest/meta-data/")).toThrow();
    expect(() => assertAllowedWeb3Url("https://localhost:3000/api")).toThrow();
    expect(() => assertAllowedWeb3Url("https://evil.example.com/steal")).toThrow();
  });

  it("ships all 8 Axiom workspaces with live APIs, zero hardcoded SOL price, and zero AI-slop artifacts", () => {
    const trencesFiles = [
      "src/routes/as/trences/route.tsx",
      "src/routes/as/trences/discover.tsx",
      "src/routes/as/trences/index.tsx",
      "src/routes/as/trences/sniper.tsx",
      "src/routes/as/trences/trackers.tsx",
      "src/routes/as/trences/perpetuals.tsx",
      "src/routes/as/trences/yield.tsx",
      "src/routes/as/trences/vision.tsx",
      "src/routes/as/trences/portfolio.tsx",
      "src/components/trences/trences-context.tsx",
      "src/components/trences/token-terminal-drawer.tsx",
      "src/components/trences/trences.css",
    ];

    for (const relPath of trencesFiles) {
      const src = readFileSync(resolve(process.cwd(), relPath), "utf8");
      expect(src, `${relPath} must not contain hardcoded SOL_IDR_EST`).not.toContain("SOL_IDR_EST");
      expect(src, `${relPath} must not contain em-dash AI slop`).not.toContain("\u2014");
      expect(src, `${relPath} must not contain Sparkles icon`).not.toContain("Sparkles");
      expect(src, `${relPath} must not contain decorative bolt emoji`).not.toContain("\u26a1");
      expect(src, `${relPath} must not contain decorative rocket emoji`).not.toContain("\ud83d\ude80");
      expect(src, `${relPath} must not contain decorative flame emoji`).not.toContain("\ud83d\udd25");
    }

    const serverFns = readFileSync(resolve(process.cwd(), "src/lib/trences.functions.ts"), "utf8");
    const requiredFns = [
      "getTrencesTerminalState",
      "getTrencesDiscoverFeedFn",
      "getTrencesTokenDeepTerminalFn",
      "getTrencesPerpetualsFn",
      "getTrencesPerpOrderbookFn",
      "getTrencesYieldPoolsFn",
      "getTrencesVisionFeedFn",
      "getTrencesWalletActivityFn",
    ];
    for (const fnName of requiredFns) {
      expect(serverFns).toContain(`export const ${fnName} = createServerFn`);
    }
    expect(serverFns).not.toContain("SOL_IDR_EST");
  });
});
