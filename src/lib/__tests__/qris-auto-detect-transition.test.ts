import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const transitionHelper = readFileSync(
  "src/components/ebry/qris-payment-transition.tsx",
  "utf8",
);
const webQris = readFileSync("src/components/ebry/qris-payment.tsx", "utf8");
const webTopup = readFileSync("src/components/ebry/topup-panel.tsx", "utf8");
const webPpobOrder = readFileSync("src/components/terasppob/ppob-order-view.tsx", "utf8");
const webPpobTopup = readFileSync("src/components/terasppob/ppob-topup-sheet.tsx", "utf8");
const webOrderPage = readFileSync(
  "src/routes/_authenticated/dashboard.pesanan.$id.tsx",
  "utf8",
);
const mobileOverlay = readFileSync(
  "mobile-app/apps/mobile/src/components/QrisFrameOverlay.tsx",
  "utf8",
);
const mobileOrder = readFileSync(
  "mobile-app/apps/mobile/src/app/order/[id].tsx",
  "utf8",
);
const mobileTopup = readFileSync(
  "mobile-app/apps/mobile/src/components/TopupBottomSheet.tsx",
  "utf8",
);

describe("QRIS Auto-Detect & In-Frame Loading -> Green Checkmark Contract (Web + Mobile)", () => {
  it("subscribes to Supabase Realtime + foreground resume check on all 4 Web QRIS surfaces", () => {
    expect(transitionHelper).toContain("postgres_changes");
    expect(transitionHelper).toContain("visibilitychange");
    expect(transitionHelper).toContain("#16A34A");
    expect(transitionHelper).toContain('role="status"');
    expect(transitionHelper).toContain("prefers-reduced-motion: reduce");

    for (const src of [webQris, webTopup, webPpobOrder, webPpobTopup]) {
      expect(src).toContain("useQrisAutoDetect");
      expect(src).toContain("useQrisPaidSequence");
      expect(src).toContain("QrisFrameStatusOverlay");
      expect(src).toContain("ebry-qris-img-exit");
    }
  });

  it("latches Web order page against Realtime unmount race before QRIS checkmark completes", () => {
    expect(webOrderPage).toContain("holdingQrisAnim");
    expect(webOrderPage).toContain("externalPaid=");
    expect(webOrderPage).toContain("onPaidTransitionStart=");
  });

  it("adds missing background polling, foreground resume check, single-fire guard, and in-frame green checkmark on Mobile", () => {
    expect(mobileOverlay).toContain("AppState.addEventListener");
    expect(mobileOverlay).toContain("#16A34A");
    expect(mobileOverlay).toContain("isReduceMotionEnabled");

    expect(mobileOrder).toContain("useForegroundResumeCheck");
    expect(mobileOrder).toContain("useMobileQrisPaidSequence");
    expect(mobileOrder).toContain("QrisFrameStatusOverlay");

    expect(mobileTopup).toContain("useForegroundResumeCheck");
    expect(mobileTopup).toContain("useMobileQrisPaidSequence");
    expect(mobileTopup).toContain("celebratedTopupIdRef");
    expect(mobileTopup).toContain("runSilentTopupCheck");
    expect(mobileTopup).toContain("QrisFrameStatusOverlay");
  });
});
