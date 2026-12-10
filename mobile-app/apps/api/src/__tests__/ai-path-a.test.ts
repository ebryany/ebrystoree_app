import { describe, expect, it, vi } from "vitest";
import { resolveMobileDeepLink } from "@ebrystore/shared";
import { isMobileHoneypotPath } from "../lib/soc-telemetry.js";
import {
  clearMobileAiRuntimeCache,
  detectObfuscatedOffPlatformScamMobile,
  loadMobileAiRuntimeConfig,
  rankForYouTerasPosts,
} from "../lib/ai-runtime.js";

describe("Mobile API Phase 0 & Path A AI Propagation", () => {
  it("blocks /as/ai and /as/scale in mobile deep links and flags them in honeypot telemetry", () => {
    expect(resolveMobileDeepLink("/as/ai")).toBeNull();
    expect(resolveMobileDeepLink("/as/ai/budget")).toBeNull();
    expect(resolveMobileDeepLink("/as/scale")).toBeNull();
    expect(resolveMobileDeepLink("/as/portal-handoff?code=abc")).toBeNull();
    expect(resolveMobileDeepLink("/as/feb/auth/admin")).toBeNull();
    expect(resolveMobileDeepLink("/produk/canva-pro")).toBe("/product/canva-pro");

    expect(isMobileHoneypotPath("/as/ai")).toBe(true);
    expect(isMobileHoneypotPath("/as/ai/agents")).toBe(true);
    expect(isMobileHoneypotPath("/as/scale/tarif")).toBe(true);
    expect(isMobileHoneypotPath("/v1/catalog/search")).toBe(false);
  });

  it("forces all mobile aiFlags off when kill_switch or mobile_enabled=false", async () => {
    clearMobileAiRuntimeCache();
    const fakeAdmin = {
      rpc: vi.fn().mockResolvedValue({
        data: {
          kill_switch: true,
          mobile_enabled: true,
          mobile_ai_flags: {
            enabled: true,
            chatSmartReply: true,
            sellerCopilot: true,
          },
          mobile_release_config: {
            latestVersion: "1.5.0",
            minVersion: "1.4.2",
            apkDownloadUrl: "https://app.ebrystore.my.id/downloads/TerasSosial-v1.5.0-arm64.apk",
          },
        },
        error: null,
      }),
    } as any;

    const cfg = await loadMobileAiRuntimeConfig(fakeAdmin);
    expect(cfg.killSwitch).toBe(true);
    expect(cfg.aiFlags.enabled).toBe(false);
    expect(cfg.aiFlags.chatSmartReply).toBe(false);
    expect(cfg.releaseConfig.latestVersion).toBe("1.5.0");
  });

  it("detects obfuscated off-platform scam patterns and ranks for_you feed while keeping pinned posts first", () => {
    expect(detectObfuscatedOffPlatformScamMobile("kirim ke w.a.m.e/628123456789")).toBe(true);
    expect(detectObfuscatedOffPlatformScamMobile("tf langsung aja kak")).toBe(true);
    expect(detectObfuscatedOffPlatformScamMobile("halo kak barang ready?")).toBe(false);

    const now = new Date().toISOString();
    const older = new Date(Date.now() - 48 * 3_600_000).toISOString();
    const ranked = rankForYouTerasPosts([
      {
        id: "low-old",
        isPinned: false,
        likesCount: 0,
        repliesCount: 0,
        repostsCount: 0,
        createdAt: older,
      } as any,
      {
        id: "high-fresh",
        isPinned: false,
        likesCount: 18,
        repliesCount: 6,
        repostsCount: 3,
        createdAt: now,
      } as any,
      {
        id: "pinned-1",
        isPinned: true,
        likesCount: 0,
        repliesCount: 0,
        repostsCount: 0,
        createdAt: older,
      } as any,
    ]);
    expect(ranked.map((p) => p.id)).toEqual(["pinned-1", "high-fresh", "low-old"]);
  });
});
