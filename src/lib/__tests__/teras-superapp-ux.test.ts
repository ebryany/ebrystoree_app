import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  notificationCategory,
  notificationHref,
  notificationSegment,
  notificationTone,
} from "@/components/ebry/notification-meta";

describe("Teras Super-App UX, Rebrand, and Conversational Commerce Contracts", () => {
  const siteHeaderSrc = readFileSync("src/components/site-header.tsx", "utf8");
  const dashboardLayoutSrc = readFileSync("src/routes/_authenticated/dashboard.tsx", "utf8");
  const dashboardIndexSrc = readFileSync("src/routes/_authenticated/dashboard.index.tsx", "utf8");
  const navRailSrc = readFileSync("src/components/threads/threads-nav-rail.tsx", "utf8");
  const rightRailSrc = readFileSync("src/components/threads/threads-right-rail.tsx", "utf8");
  const feedSrc = readFileSync("src/components/threads/threads-feed.tsx", "utf8");
  const reelsSrc = readFileSync("src/components/threads/threads-reels.tsx", "utf8");
  const cardSrc = readFileSync("src/components/threads/thread-card.tsx", "utf8");
  const commerceCardSrc = readFileSync("src/components/threads/thread-commerce-card.tsx", "utf8");
  const composerSrc = readFileSync("src/components/threads/thread-composer.tsx", "utf8");
  const profileViewSrc = readFileSync("src/components/threads/threads-profile-view.tsx", "utf8");
  const utilityStripSrc = readFileSync("src/components/threads/teras-utility-strip.tsx", "utf8");
  const etalaseShelfSrc = readFileSync("src/components/threads/teras-etalase-shelf.tsx", "utf8");
  const activeStripSrc = readFileSync("src/components/threads/teras-active-strip.tsx", "utf8");
  const socialDrawerSrc = readFileSync("src/components/threads/teras-social-drawer.tsx", "utf8");
  const brandSrc = readFileSync("src/components/threads/teras-brand.tsx", "utf8");
  const quickCheckoutSrc = readFileSync("src/components/ebry/quick-checkout-sheet.tsx", "utf8");
  const omniSearchSrc = readFileSync("src/components/ebry/omni-search-dialog.tsx", "utf8");
  const digitalReceiptSrc = readFileSync("src/components/ebry/digital-receipt.tsx", "utf8");
  const chatSplitSrc = readFileSync("src/components/chat/chat-split.tsx", "utf8");
  const chatWindowSrc = readFileSync("src/components/chat/chat-window.tsx", "utf8");
  const chatContextSrc = readFileSync("src/components/chat/chat-store-context.tsx", "utf8");
  const miniChatSrc = readFileSync("src/components/chat/mini-chat-dock.tsx", "utf8");
  const inquiryThreadSrc = readFileSync("src/components/inquiry/inquiry-thread.tsx", "utf8");
  const inquiriesFnSrc = readFileSync("src/lib/inquiries.functions.ts", "utf8");
  const notifPageSrc = readFileSync("src/routes/_authenticated/dashboard.notifikasi.tsx", "utf8");
  const publicThreadSrc = readFileSync("src/routes/t.$id.tsx", "utf8");
  const publicProfileSrc = readFileSync("src/routes/u.$handle.tsx", "utf8");

  it("classifies Teras community notifications and routes social_post clicks to thread detail", () => {
    expect(notificationCategory("social_thread")).toBe("komunitas");
    expect(notificationSegment("social_thread")).toBe("komunitas");
    expect(notificationSegment("product_inquiry.reply")).toBe("komunitas");
    expect(notificationSegment("order.paid")).toBe("transaksi");
    expect(notificationSegment("payment.verified")).toBe("transaksi");
    expect(notificationSegment("credit.topup")).toBe("transaksi");
    expect(notificationTone("social_thread").label).toBe("Balasan Teras");
    expect(
      notificationHref(
        {
          type: "social_thread",
          related_type: "social_post",
          related_id: "11111111-2222-4333-8444-555555555555",
        },
        false,
      ),
    ).toEqual({
      to: "/dashboard/thread/$id",
      params: { id: "11111111-2222-4333-8444-555555555555" },
    });
    expect(notifPageSrc).toContain("Pesanan &amp; Transaksi");
    expect(notifPageSrc).toContain("Aktivitas Teras");
    expect(notifPageSrc).toContain("ebry-saas-tab");
    expect(notifPageSrc).not.toContain("bg-gradient-to-br");

    const bellSrc = readFileSync("src/components/ebry/notification-bell.tsx", "utf8");
    const toastSrc = readFileSync("src/components/ebry/notification-toast.tsx", "utf8");
    const inlineToastSrc = readFileSync("src/components/ebry/inline-toasts.tsx", "utf8");
    const sonnerSrc = readFileSync("src/components/ui/sonner.tsx", "utf8");
    const rootSrc = readFileSync("src/routes/__root.tsx", "utf8");
    expect(bellSrc).toContain("apple-notif-surface");
    expect(bellSrc).not.toContain("animate-ping");
    expect(bellSrc).not.toContain("animate-bounce");
    expect(toastSrc).toContain("apple-notif-surface");
    expect(toastSrc).toContain("ebry-notif-live-global");
    expect(sonnerSrc).toContain("apple-notif-surface");
    expect(inlineToastSrc).toContain("onFocusCapture");
    expect(rootSrc).toContain("ebry-notif-live-global");
  });

  it("uses clean Teras & Reels UI labels consistently across feed, reels, profile, and composer", () => {
    expect(siteHeaderSrc).toContain("TerasMark");
    expect(siteHeaderSrc).not.toContain("> Threads");
    expect(dashboardLayoutSrc).toContain('label: "Teras"');
    expect(dashboardIndexSrc).toContain("Teras Komunitas | Ebrystore");
    expect(navRailSrc).toContain("SocialMenuIcon");
    expect(navRailSrc).toContain("SocialBellIcon");
    expect(navRailSrc).toContain("SocialBagIcon");
    expect(navRailSrc).toContain("SocialLibraryIcon");
    expect(navRailSrc).toContain("SocialQuillIcon");
    expect(navRailSrc).toContain("RailProfileAvatar");
    expect(navRailSrc).toContain("Beranda Teras");
    expect(navRailSrc).not.toContain("Notif Pesanan");
    expect(navRailSrc).not.toContain("emerald-600");
    expect(navRailSrc).not.toContain("rose-600");
    expect(feedSrc).toContain('label: "Reels"');
    expect(feedSrc).not.toContain('label: "Klip"');
    expect(feedSrc).toContain('label: "Etalase"');
    expect(feedSrc).not.toContain(">Threads<");
    expect(reelsSrc).toContain("Belum ada Video Reels");
    expect(reelsSrc).not.toContain("Belum ada Video Klip");
    expect(reelsSrc).not.toContain("<Zap");
    expect(reelsSrc).not.toContain("emerald-");
    expect(profileViewSrc).toContain('label: "Reels"');
    expect(profileViewSrc).not.toContain('label: "Klip"');
    expect(composerSrc).toContain('"Reels baru"');
    expect(publicThreadSrc).toContain("Kembali ke Teras");
    expect(publicProfileSrc).toContain("Kembali ke Teras");
  });

  it("eliminates dashboard header double-chrome and mounts unified super-app hosts", () => {
    expect(siteHeaderSrc).toContain("dashboardShell");
    expect(siteHeaderSrc).toContain("onOpenOmniSearch");
    expect(dashboardLayoutSrc).toContain(
      "<SiteHeader dashboardShell onOpenOmniSearch={openOmniSearch} />",
    );
    expect(dashboardLayoutSrc).toContain("<QuickCheckoutHost />");
    expect(dashboardLayoutSrc).toContain("<OmniSearchDialog />");
    expect(dashboardLayoutSrc).toContain("<MiniChatDock />");
    expect(siteHeaderSrc).toContain("<TerasUtilityStrip />");
    expect(feedSrc).not.toContain("<TerasUtilityStrip />");
    expect(feedSrc).toContain("<TerasActiveStrip");
    expect(feedSrc).toContain("<TerasEtalaseShelf />");
    expect(utilityStripSrc).toContain("xl:hidden");
  });

  it("implements Quick-Checkout Sheet, Omni-Search, and Top-Up with native <dialog> best practices", () => {
    for (const src of [quickCheckoutSrc, omniSearchSrc, utilityStripSrc]) {
      expect(src).toContain("<dialog");
      expect(src).toContain("dialog.showModal()");
      expect(src).toContain('closedby: "any"');
      expect(src).toContain("getBoundingClientRect()");
      expect(src).toContain('returnValue = ""');
      expect(src).not.toContain('role="dialog"');
      expect(src).not.toContain("aria-modal");
    }
    expect(quickCheckoutSrc).toContain("createDigitalOrder");
    expect(quickCheckoutSrc).toContain("applyCreditToOrder");
    expect(quickCheckoutSrc).toContain("DigitalReceiptPanel");
    expect(quickCheckoutSrc).toContain("QrisPayment");
    expect(commerceCardSrc).toContain("openQuickCheckout");
    expect(commerceCardSrc).toContain("openMiniChat");
    expect(chatWindowSrc).toContain("openQuickCheckout");
    expect(etalaseShelfSrc).toContain("openQuickCheckout");
    expect(etalaseShelfSrc).toContain("listProductShelves");
    expect(activeStripSrc).toContain("if (creators.length === 0) return null");
  });

  it("wires review flywheel, 3-column buyer chat store context, buyer filters, and progressive clamp", () => {
    expect(digitalReceiptSrc).toContain("reviewProductId");
    expect(digitalReceiptSrc).toContain("Bagikan ke Teras");
    expect(composerSrc).toContain("initialCommerceItem");
    expect(inquiriesFnSrc).toContain("export const getBuyerChatStoreContext");
    expect(chatContextSrc).toContain("getBuyerChatStoreContext");
    expect(chatContextSrc).toContain("Info Toko & Pesanan");
    expect(inquiryThreadSrc).toContain("ChatStoreContextPanel");
    expect(inquiryThreadSrc).toContain("hideContextPanel");
    expect(miniChatSrc).toContain("hideContextPanel");
    expect(chatSplitSrc).toContain("Disematkan");
    expect(chatSplitSrc).toContain('label: "Aktif"');
    expect(cardSrc).toContain("Lihat selengkapnya");
    expect(cardSrc).toContain("line-clamp-5");
  });

  it("enforces anti-slop editorial discipline across Teras feed, cards, and rails", () => {
    // Explicit feed error state (R-27) + off-screen content-visibility deferral
    expect(feedSrc).toContain("feedQ.isError");
    expect(feedSrc).toContain("Linimasa Teras gagal dimuat");
    expect(feedSrc).toContain("teras-feed-item-deferred");
    expect(feedSrc).toContain("teras-tab-btn");
    // Single flush underline tab indicator without double pill+underline slop
    expect(feedSrc).not.toContain("teras-feed-segment");
    expect(feedSrc).not.toContain("bg-surface/90 p-1");
    expect(profileViewSrc).not.toContain("bg-surface/90 p-1");
    // No duplicate floating compose FAB competing with rail + MiniChatDock
    expect(feedSrc).not.toContain("fixed bottom-7 right-7");
    // No generic Zap/lightning icon or hardcoded off-palette emerald pills on post cards
    expect(cardSrc).not.toContain("<Zap");
    expect(cardSrc).not.toContain("emerald-");
    // No dark fintech box or nested card-in-card in right rail; clean monochrome social follow & dark-safe profile
    expect(rightRailSrc).not.toContain("bg-foreground p-3.5 text-background");
    expect(rightRailSrc).not.toContain("rounded-[26px]");
    expect(rightRailSrc).not.toContain("bg-surface/85 p-3.5");
    expect(profileViewSrc).not.toContain("bg-sky-50/85");
    expect(profileViewSrc).not.toContain("ebry-saas-hero-wash");
    expect(profileViewSrc).toContain('layoutId="teras-profile-active-tab-line"');
    // Header profil modern: tanpa pil ganda "Terverifikasi" di baris atas; @handle rapat di bawah nama + Settings sejajar tombol aksi
    expect(profileViewSrc).not.toContain('? "Terverifikasi" : "Verifikasi"');
    expect(profileViewSrc).toContain("grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]");
    expect(profileViewSrc).toContain("identityLockup");
    expect(activeStripSrc).toContain("xl:hidden");
    expect(activeStripSrc).not.toContain("ring-2 ring-primary/45");
  });

  it("enforces modern 3-column desktop social hub & new floating capsule mobile UX", () => {
    // Modern mobile top bar on Teras with TerasWordmark, SocialMenuIcon, quick search, and left social drawer
    expect(siteHeaderSrc).toContain("socialMobileHeader");
    expect(siteHeaderSrc).toContain("teras-site-header");
    expect(siteHeaderSrc).toContain("<TerasWordmark />");
    expect(siteHeaderSrc).toContain("<SocialMenuIcon />");
    expect(siteHeaderSrc).toContain("TerasSocialDrawerContent");
    expect(brandSrc).toContain("export function TerasWordmark");
    expect(brandSrc).toContain("export function SocialMenuIcon");
    expect(socialDrawerSrc).toContain("<TerasUtilityStrip />");
    expect(socialDrawerSrc).toContain("ebrystore.theme");

    // Desktop 3-column left rail: real 3-stat mini profile + Ebrystore primary active pill + real Followed contacts
    expect(navRailSrc).toContain("myPostsCount");
    expect(navRailSrc).toContain("followedContacts");
    expect(navRailSrc).toContain("Ringkasan profil Anda");
    expect(navRailSrc).toContain("Kreator dan toko yang diikuti");
    expect(navRailSrc).toContain("border border-border/85 bg-card shadow-2xs");
    expect(navRailSrc).toContain("bg-primary");

    // Desktop 3-column right rail: real Messages/Chat Toko panel + MiniChatDock trigger + Suggestions + Saldo
    expect(rightRailSrc).toContain("listMyInquiries");
    expect(rightRailSrc).toContain("openMiniChat");
    expect(rightRailSrc).toContain("Saran untuk Anda");
    expect(rightRailSrc).toContain("Saldo Ebrystore");

    // Center feed: unified single sticky flush-underline tab bar (mobile & desktop), zero duplicate search/compose chrome
    expect(feedSrc).toContain('layoutId="teras-active-tab-line"');
    expect(feedSrc).toContain("teras-center-stage");
    expect(feedSrc).toContain("bg-primary");
    expect(feedSrc).not.toContain("Buat Kiriman");
    expect(feedSrc).toContain('variant="flat"');
    expect(feedSrc).toContain("terasHeaderHidden");
    expect(feedSrc).not.toContain("<TerasUtilityStrip />");
    expect(feedSrc).toContain("onFollow={(uid) => void handleFollow(uid)}");

    // Inline quick composer with quick action pills (Foto, Reels, Produk & Jasa, Polling)
    expect(composerSrc).toContain("Apa yang baru?");
    expect(composerSrc).toContain("Utas baru");
    expect(composerSrc).toContain("Produk &amp; Jasa");
    expect(composerSrc).not.toContain("<Zap");
    expect(composerSrc).not.toContain("emerald-");
    expect(composerSrc).not.toContain("ManyChat");

    // In-feed "Saran untuk diikuti" horizontal cards on < xl
    expect(activeStripSrc).toContain("Saran untuk diikuti");
    expect(activeStripSrc).toContain("teras-avatar-rail");
    expect(activeStripSrc).toContain('size="rail"');

    // New floating capsule mobile dock with accessible labels, safe-area padding, primary `+` button, and real badges
    const mobileDockSrc = navRailSrc.slice(navRailSrc.indexOf("export function ThreadsMobileDock"));
    expect(dashboardLayoutSrc).toContain("pendingOrdersCount={pendingOrdersCount}");
    expect(mobileDockSrc).toContain("pendingOrdersCount");
    expect(mobileDockSrc).not.toContain("{unread > 0 ?");
    expect(mobileDockSrc).not.toContain("ios-glass-bar");
    expect(mobileDockSrc).toContain("DockHomeIcon");
    expect(mobileDockSrc).toContain("teras-mobile-dock");
    expect(mobileDockSrc).toContain("h-10 w-12 place-items-center rounded-xl bg-primary");
  });

  it("keeps every new and updated Teras/Chat/Quick-Checkout/Library UI file free of em dashes", () => {
    const myProductsSrc = readFileSync("src/routes/_authenticated/dashboard.produk-saya.tsx", "utf8");
    const myProfileRouteSrc = readFileSync("src/routes/_authenticated/dashboard.profil.tsx", "utf8");
    expect(myProductsSrc).toContain('role="tablist"');
    expect(myProductsSrc).toContain("Produk &amp; masa berlaku");
    const settingsSrc = readFileSync("src/routes/_authenticated/dashboard.pengaturan.tsx", "utf8");
    const editorSrc = readFileSync("src/components/threads/threads-profile-editor.tsx", "utf8");
    const onlineSrc = readFileSync("src/components/threads/threads-online.tsx", "utf8");
    const notesStripSrc = readFileSync("src/components/threads/teras-notes-strip.tsx", "utf8");
    const interactiveCardsSrc = readFileSync("src/components/threads/teras-interactive-cards.tsx", "utf8");
    const reactionWheelSrc = readFileSync("src/components/threads/teras-reaction-wheel.tsx", "utf8");
    const threadDetailSrc = readFileSync("src/routes/_authenticated/dashboard.thread.$id.tsx", "utf8");
    const commerceWidgetsSrc = readFileSync("src/components/threads/teras-commerce-widgets.tsx", "utf8");
    const communityWidgetsSrc = readFileSync("src/components/threads/teras-community-widgets.tsx", "utf8");

    // Edit profil & pengaturan memakai tampilan inline iOS glass tanpa pop-up Dialog/Sheet dan bebas teks "Threads"
    expect(editorSrc).toContain("TerasProfileEditorInline");
    expect(editorSrc).not.toContain("<Dialog");
    expect(editorSrc).not.toContain("Edit profil Threads");
    expect(onlineSrc).not.toContain("Anggota Threads");
    expect(onlineSrc).not.toContain("di Threads");
    expect(profileViewSrc).not.toContain("<ThreadsProfileEditor");
    expect(profileViewSrc).toContain('search: { edit: "profil" }');
    expect(settingsSrc).toContain("TerasProfileEditorInline");
    expect(settingsSrc).toContain("teras-ios-glass-card");
    expect(settingsSrc).toContain("teras-ios-glass-bar");
    expect(settingsSrc).not.toContain("<Sheet");
    expect(settingsSrc).not.toContain("<Dialog");
    expect(settingsSrc).not.toContain("ebry-saas-hero-wash");

    // Teras Interactive Micro-Play: Notes 24 Jam inline tanpa pop-up, Spoiler, Scratch Voucher, Before/After, Reaction Wheel
    expect(notesStripSrc).toContain("teras-note-bubble");
    expect(notesStripSrc).toContain("teras-ios-glass-card");
    expect(notesStripSrc).not.toContain("<Dialog");
    expect(notesStripSrc).not.toContain("border-dashed");
    expect(notesStripSrc).not.toContain("Bagikan status singkat, info promo");
    expect(notesStripSrc).toContain("showRailFade");
    expect(interactiveCardsSrc).toContain("ThreadSpoilerCard");
    expect(interactiveCardsSrc).toContain("ThreadScratchVoucherCard");
    expect(interactiveCardsSrc).toContain("Buka langsung");
    expect(interactiveCardsSrc).toContain('role="slider"');
    expect(reactionWheelSrc).toContain("teras-reaction-wheel");
    expect(reactionWheelSrc).toContain('role="toolbar"');
    expect(feedSrc).toContain("<TerasNotesStrip");
    expect(cardSrc).toContain("<ThreadReactionWheelTrigger");
    expect(cardSrc).toContain("<ThreadBeforeAfterCard");
    expect(composerSrc).toContain("Kartu gosok voucher");
    expect(composerSrc).toContain("Slider Sebelum / Sesudah");

    // Paket 2 Polish UI/UX Teras & Mobile
    expect(threadDetailSrc).toContain("teras-ios-glass-bar sticky top-[56px]");
    expect(threadDetailSrc).toContain("handleInlineReplySubmit");
    expect(threadDetailSrc).toContain('aria-label="Memuat detail utas"');
    expect(cardSrc).toContain('aria-label={post.viewerBookmarked ? "Hapus dari tersimpan" : "Simpan utas"}');
    expect(rightRailSrc).toContain("divide-y divide-border/75");
    expect(rightRailSrc).not.toContain("shadow-[var(--elev-1)]");
    expect(activeStripSrc).toContain("border-b border-border/75 bg-card");
    expect(navRailSrc).toContain("ebry:teras-scroll-top");
    expect(feedSrc).toContain("ebry:teras-scroll-top");
    expect(feedSrc).toContain('aria-label="Topik aktif Teras"');
    expect(feedSrc).toContain("Tarik untuk segarkan");

    // Paket 3 & 4: Traktir Saldo inline, Photo Hotspot, Bounty Board, Hype Mingguan, Starter Packs, & Reels 2x/Double-Tap/Scrubber
    expect(commerceWidgetsSrc).toContain("ThreadPhotoHotspotsOverlay");
    expect(commerceWidgetsSrc).toContain("ThreadBountyCard");
    expect(commerceWidgetsSrc).toContain("ThreadTipInlinePanel");
    expect(commerceWidgetsSrc).toContain("openQuickCheckout");
    expect(commerceWidgetsSrc).not.toContain("<Dialog");
    expect(communityWidgetsSrc).toContain("ThreadHypeButton");
    expect(communityWidgetsSrc).toContain("TerasWeeklyHypeSpotlight");
    expect(communityWidgetsSrc).toContain("TerasStarterPacksPanel");
    expect(reelsSrc).toContain("2x kecepatan");
    expect(reelsSrc).toContain("playbackRate = 2");
    expect(reelsSrc).toContain('role="slider"');
    expect(feedSrc).toContain('{ id: "bounty", label: "Dicari" }');
    expect(feedSrc).toContain("<TerasStarterPacksPanel compact />");
    expect(rightRailSrc).toContain("<TerasWeeklyHypeSpotlight />");
    expect(rightRailSrc).toContain("<TerasStarterPacksPanel />");

    for (const src of [
      utilityStripSrc,
      etalaseShelfSrc,
      activeStripSrc,
      socialDrawerSrc,
      brandSrc,
      composerSrc,
      quickCheckoutSrc,
      omniSearchSrc,
      chatContextSrc,
      miniChatSrc,
      feedSrc,
      navRailSrc,
      rightRailSrc,
      cardSrc,
      commerceCardSrc,
      reelsSrc,
      profileViewSrc,
      myProfileRouteSrc,
      myProductsSrc,
      notifPageSrc,
      settingsSrc,
      editorSrc,
      notesStripSrc,
      interactiveCardsSrc,
      reactionWheelSrc,
      threadDetailSrc,
      commerceWidgetsSrc,
      communityWidgetsSrc,
    ]) {
      expect(src).not.toContain("\u2014");
    }
  });

  it("prevents mobile horizontal viewport shift and clipping when interacting with Simpan utas and Teras strips", () => {
    const communityWidgetsSrc = readFileSync(
      "src/components/threads/teras-community-widgets.tsx",
      "utf8",
    );
    const reactionWheelSrc = readFileSync(
      "src/components/threads/teras-reaction-wheel.tsx",
      "utf8",
    );
    const threadDetailSrc = readFileSync(
      "src/routes/_authenticated/dashboard.thread.$id.tsx",
      "utf8",
    );

    // ThreadCard clips horizontal card bleed safely without breaking sticky ancestors, adapts multi-photo mosaic (2-up, 3-up collage, 2x2), and wraps/compacts action bar on mobile
    expect(cardSrc).toContain("min-w-0 max-w-full overflow-x-clip");
    expect(cardSrc).toContain(
      "-ml-1 mt-1.5 flex max-w-[calc(100%+0.25rem)] flex-wrap items-center gap-x-0.5 gap-y-1",
    );
    expect(cardSrc).toContain("grid-cols-[1.35fr_1fr] grid-rows-2");
    expect(cardSrc).toContain("+{extraCount}");

    // ThreadHypeButton hides "Hype" label on narrow mobile screens (< sm) when count is 0, matching "Traktir"
    expect(communityWidgetsSrc).toContain('<span className="hidden sm:inline">Hype</span>');

    // Floating reaction wheel stays inside mobile left/right viewport edges
    expect(reactionWheelSrc).toContain(
      "-left-8 z-30 mb-2 flex max-w-[calc(100vw-1.5rem)] items-center gap-0.5 p-1 sm:left-1/2 sm:-translate-x-1/2",
    );

    // Stage columns, DashboardLayout root, & horizontal tab/account scrollers contain overscroll without breaking position: sticky headers
    expect(dashboardLayoutSrc).toContain("w-full max-w-full flex-col overflow-x-clip");
    expect(feedSrc).toContain(
      "threads-stage-column min-h-[calc(100dvh-5rem)] min-w-0 max-w-full",
    );
    expect(feedSrc).toContain("overflow-x-auto overscroll-x-contain [scroll-snap-type:inline_proximity]");
    expect(profileViewSrc).toContain(
      "min-w-0 max-w-full flex-nowrap items-stretch overflow-x-auto overscroll-x-contain",
    );
    expect(dashboardLayoutSrc).toContain('isThreadsSurface\n                ? "min-w-0 w-full"');
    expect(threadDetailSrc).toContain(
      "threads-stage-column min-h-[calc(100dvh-5rem)] min-w-0 max-w-full",
    );
    expect(threadDetailSrc).not.toContain("threads-stage-column min-h-[calc(100dvh-5rem)] overflow-hidden");

    // Low-elevation SaaS architectural discipline across Teras Desktop + Mobile + Public Social (zero box-shadow/dot-grid slop)
    expect(dashboardLayoutSrc).toContain("teras-shell-bg");
    expect(dashboardLayoutSrc).not.toContain("teras-studio-canvas");
    expect(navRailSrc).not.toContain("teras-studio-card");
    expect(rightRailSrc).not.toContain("teras-studio-card");
    expect(cardSrc).not.toContain("teras-studio-card");
    expect(composerSrc).not.toContain("teras-studio-card");
    expect(profileViewSrc).toContain("teras-center-stage");
    expect(publicProfileSrc).toContain("teras-shell-bg");
    expect(publicThreadSrc).toContain("teras-shell-bg");

    // Editorial Share PNG Studio & Pop-up Native Dialog Discipline
    const shareCardSrc = readFileSync("src/components/threads/thread-share-card.tsx", "utf8");
    const verifyDialogSrc = readFileSync(
      "src/components/threads/social-verification-request-dialog.tsx",
      "utf8",
    );
    expect(shareCardSrc).toContain("renderShareCardToCanvas");
    expect(shareCardSrc).toContain('closedby: "any"');
    expect(shareCardSrc).not.toContain("EBRYSTORE TERAS");
    expect(shareCardSrc).not.toContain("emerald-600");
    expect(shareCardSrc).not.toContain("\u2014");
    expect(verifyDialogSrc).not.toContain("Teras &amp; Klip");
    expect(verifyDialogSrc).not.toContain("\u2014");
  });
});
