import { useRef, useState, type KeyboardEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Layers, Link2, Mail, SlidersHorizontal } from "@/components/icons/lucide-compat";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioPageHeader,
  StudioSchemaBanner,
  StudioStatStrip,
} from "@/components/studio/studio-ui";
import { FounderOsMarketingTab } from "@/components/studio/founder-os-marketing-tab";
import { FounderOsOutreachTab } from "@/components/studio/founder-os-outreach-tab";
import { FounderOsSkillsTab } from "@/components/studio/founder-os-skills-tab";
import { FounderOsComposioTab } from "@/components/studio/founder-os-composio-tab";
import { getFounderOsOverview } from "@/lib/promo-founder-os.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/see/_dashboard/studio/composio")({
  component: StudioFounderOsPage,
});

type TabKey = "marketing" | "outreach" | "skills" | "composio";

const TABS: ReadonlyArray<{
  key: TabKey;
  id: string;
  label: string;
  icon: typeof Layers;
}> = [
  { key: "marketing", id: "founder-tab-marketing", label: "Marketing & Skills Pipeline", icon: Layers },
  { key: "outreach", id: "founder-tab-outreach", label: "Outreach & Investor Pitch", icon: Mail },
  { key: "skills", id: "founder-tab-skills", label: "Skills Pipeline Builder", icon: SlidersHorizontal },
  { key: "composio", id: "founder-tab-composio", label: "Koneksi Composio (OAuth Hub)", icon: Link2 },
];

function StudioFounderOsPage() {
  const fetchOverview = useServerFn(getFounderOsOverview);
  const [activeTab, setActiveTab] = useState<TabKey>("marketing");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const overviewQ = useQuery({
    queryKey: ["founder-os-overview"],
    queryFn: () => fetchOverview({}),
  });

  if (overviewQ.isPending) {
    return <AdminLoading label="Memuat Founder OS & Koneksi Composio..." />;
  }

  const data = overviewQ.data;
  if (!data || data.forbidden) {
    return (
      <StudioEmptyState
        title="Akses Founder OS belum tersedia"
        description="Akun Anda memerlukan izin promo.view di portal /see untuk mengelola Skills Pipeline, Composio, dan Outreach."
      />
    );
  }

  const activeConnected = data.composio.accounts.filter((a) => a.status === "ACTIVE");
  const gmailConnected = activeConnected.some((a) => a.toolkitSlug === "gmail");
  const repliedCount = data.leads.filter((l) => l.status === "replied").length;
  const activeSkillsCount = data.skills.filter((s) => s.is_enabled).length;
  const defaultWaPhone = data.campaigns[0]?.founder_wa_phone ?? "";

  function selectTab(nextKey: TabKey, idx: number, focusIt = false) {
    setActiveTab(nextKey);
    const el = tabRefs.current[idx];
    if (el) {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focusIt) el.focus();
    }
  }

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = (idx + 1) % TABS.length;
      selectTab(TABS[next]!.key, next, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = (idx - 1 + TABS.length) % TABS.length;
      selectTab(TABS[prev]!.key, prev, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectTab(TABS[0]!.key, 0, true);
    } else if (e.key === "End") {
      e.preventDefault();
      const last = TABS.length - 1;
      selectTab(TABS[last]!.key, last, true);
    }
  }

  const activeTabMeta = TABS.find((t) => t.key === activeTab) ?? TABS[0];

  return (
    <div className="space-y-6">
      <StudioPageHeader
        title="Founder OS: Skills Pipeline & Composio Hub"
        description="Jalankan Playbook Marketing 5-Skill (9Router + Light Studio Sharp + Composio + OpenWA) dan Pipeline Outreach Email Investor / Klien dengan drip anti-spam dan deteksi balasan otomatis."
      />

      <StudioSchemaBanner
        schemaReady={data.schemaReady}
        migrationName="20261218020000_studio_composio_founder_os.sql"
      />

      <StudioStatStrip
        items={[
          {
            label: "Akun Composio Aktif",
            value: activeConnected.length,
            tone: activeConnected.length > 0 ? "primary" : "warning",
            hint: data.composio.configured ? `Entity: ${data.composio.entityId}` : "Isi API Key di tab Composio",
          },
          {
            label: "Skills Pipeline Aktif",
            value: `${activeSkillsCount} / ${data.skills.length || 10}`,
            hint: "5 Marketing + 5 Outreach",
          },
          {
            label: "Lead Outreach CRM",
            value: data.leads.length,
            hint: `${data.sentTodayCount} email terkirim hari ini`,
          },
          {
            label: "Balasan Investor / Klien",
            value: repliedCount,
            tone: repliedCount > 0 ? "primary" : "default",
            hint: "Auto-stop follow-up + alert WA",
          },
        ]}
      />

      {/* Single-row scrollable accessible tablist (Modern Web Guidance: tabs) */}
      <div className="border-b border-border">
        <div
          role="tablist"
          aria-label="Modul Founder OS Studio"
          className="flex flex-nowrap gap-1 overflow-x-auto pb-px"
        >
          {TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = tab.key === activeTab;
            return (
              <button
                key={tab.key}
                ref={(node) => {
                  tabRefs.current[idx] = node;
                }}
                id={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tab.key, idx)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={cn(
                  "relative flex shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "text-primary after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Panel Container */}
      <div role="tabpanel" aria-labelledby={activeTabMeta.id}>
        {activeTab === "marketing" ? (
          <FounderOsMarketingTab
            runs={data.pipelineRuns}
            products={data.products}
            defaultFounderWaPhone={defaultWaPhone}
          />
        ) : activeTab === "outreach" ? (
          <FounderOsOutreachTab
            campaigns={data.campaigns}
            leads={data.leads}
            suppressions={data.suppressions}
            sentTodayCount={data.sentTodayCount}
            gmailConnected={gmailConnected}
          />
        ) : activeTab === "skills" ? (
          <FounderOsSkillsTab skills={data.skills as any} />
        ) : (
          <FounderOsComposioTab composio={data.composio} />
        )}
      </div>
    </div>
  );
}
