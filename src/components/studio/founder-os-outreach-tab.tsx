import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Ban,
  CheckCircle2,
  Copy,
  Edit3,
  FileSpreadsheet,
  Inbox,
  Mail,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Upload,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StudioEmptyState, StudioStatusBadge } from "@/components/studio/studio-ui";
import {
  addOutreachLeads,
  addOutreachSuppression,
  approveOutreachLeads,
  generateOutreachPitches,
  runOutreachDripNow,
  saveOutreachCampaign,
  syncOutreachRepliesNow,
  updateOutreachLeadCopy,
} from "@/lib/promo-founder-os.functions";
import { cn } from "@/lib/utils";

type Props = {
  campaigns: Array<Record<string, any>>;
  leads: Array<Record<string, any>>;
  suppressions: Array<Record<string, any>>;
  sentTodayCount: number;
  gmailConnected: boolean;
};

const LEAD_STATUS_TONE: Record<string, "neutral" | "primary" | "success" | "warning" | "danger"> = {
  new: "neutral",
  drafted: "primary",
  approved: "warning",
  gmail_draft: "primary",
  sent: "primary",
  followup_1: "primary",
  followup_2: "primary",
  replied: "success",
  suppressed: "danger",
  bounced: "danger",
  failed: "danger",
};

export function FounderOsOutreachTab({
  campaigns,
  leads,
  suppressions,
  sentTodayCount,
  gmailConnected,
}: Props) {
  const qc = useQueryClient();
  const saveCampaignFn = useServerFn(saveOutreachCampaign);
  const addLeadsFn = useServerFn(addOutreachLeads);
  const generatePitchFn = useServerFn(generateOutreachPitches);
  const approveLeadsFn = useServerFn(approveOutreachLeads);
  const updateLeadFn = useServerFn(updateOutreachLeadCopy);
  const addSuppressionFn = useServerFn(addOutreachSuppression);
  const runDripFn = useServerFn(runOutreachDripNow);
  const syncRepliesFn = useServerFn(syncOutreachRepliesNow);

  const activeCamp = campaigns[0] ?? null;

  const [campName, setCampName] = useState("");
  const [segment, setSegment] = useState<"investor" | "client" | "partner">("investor");
  const [campStatus, setCampStatus] = useState<"draft" | "active" | "paused" | "completed">("paused");
  const [senderName, setSenderName] = useState("Febryanus Tambing");
  const [senderRole, setSenderRole] = useState("Founder, Ebrystore");
  const [pitchKb, setPitchKb] = useState("");
  const [pitchDeckUrl, setPitchDeckUrl] = useState("");
  const [calendarUrl, setCalendarUrl] = useState("");
  const [founderWaPhone, setFounderWaPhone] = useState("");
  const [deliveryChannel, setDeliveryChannel] = useState<"composio_gmail" | "composio_gmail_draft">(
    "composio_gmail",
  );
  const [dailyLimit, setDailyLimit] = useState(15);
  const [minGap, setMinGap] = useState(4);
  const [maxGap, setMaxGap] = useState(8);
  const [hourStart, setHourStart] = useState(9);
  const [hourEnd, setHourEnd] = useState(16);
  const [f1Days, setF1Days] = useState(3);
  const [f2Days, setF2Days] = useState(7);
  const [requireApproval, setRequireApproval] = useState(true);
  const [killSwitch, setKillSwitch] = useState(false);

  // Form intake lead
  const [intakeMode, setIntakeMode] = useState<"single" | "csv" | "google_sheets">("single");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadEmailTouched, setLeadEmailTouched] = useState(false);
  const [leadName, setLeadName] = useState("");
  const [leadCompany, setLeadCompany] = useState("");
  const [leadRole, setLeadRole] = useState("");
  const [leadType, setLeadType] = useState<"investor" | "client" | "partner">("investor");
  const [leadFocus, setLeadFocus] = useState("");
  const [leadWebsite, setLeadWebsite] = useState("");
  const [csvText, setCsvText] = useState("");
  const [spreadsheetId, setSpreadsheetId] = useState("");
  const [sheetRange, setSheetRange] = useState("Sheet1!A1:G200");

  // Filter & selection & edit modal
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [editingLead, setEditingLead] = useState<Record<string, any> | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editF1, setEditF1] = useState("");
  const [editF2, setEditF2] = useState("");
  const [suppressEmail, setSuppressEmail] = useState("");
  const [suppressNote, setSuppressNote] = useState("");

  useEffect(() => {
    if (!activeCamp) return;
    setCampName(activeCamp.name ?? "");
    setSegment(activeCamp.target_segment ?? "investor");
    setCampStatus(activeCamp.status ?? "paused");
    setSenderName(activeCamp.sender_name ?? "Febryanus Tambing");
    setSenderRole(activeCamp.sender_role ?? "Founder, Ebrystore");
    setPitchKb(activeCamp.founder_pitch_kb ?? "");
    setPitchDeckUrl(activeCamp.pitch_deck_url ?? "");
    setCalendarUrl(activeCamp.calendar_booking_url ?? "");
    setFounderWaPhone(activeCamp.founder_wa_phone ?? "");
    setDeliveryChannel(activeCamp.delivery_channel ?? "composio_gmail");
    setDailyLimit(Number(activeCamp.daily_send_limit ?? 15));
    setMinGap(Number(activeCamp.min_gap_minutes ?? 4));
    setMaxGap(Number(activeCamp.max_gap_minutes ?? 8));
    setHourStart(Number(activeCamp.active_hour_start_wib ?? 9));
    setHourEnd(Number(activeCamp.active_hour_end_wib ?? 16));
    setF1Days(Number(activeCamp.followup_1_delay_days ?? 3));
    setF2Days(Number(activeCamp.followup_2_delay_days ?? 7));
    setRequireApproval(Boolean(activeCamp.require_approval));
    setKillSwitch(Boolean(activeCamp.kill_switch));
  }, [activeCamp]);

  const campaignLeads = useMemo(() => {
    const scoped = activeCamp ? leads.filter((l) => l.campaign_id === activeCamp.id) : leads;
    if (statusFilter === "all") return scoped;
    return scoped.filter((l) => l.status === statusFilter);
  }, [leads, activeCamp, statusFilter]);

  const repliedLeads = useMemo(
    () => leads.filter((l) => l.status === "replied"),
    [leads],
  );

  const leadEmailInvalid =
    leadEmailTouched && leadEmail.trim().length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(leadEmail.trim());

  const saveCampMut = useMutation({
    mutationFn: () => {
      if (!activeCamp) throw new Error("Kampanye belum tersedia.");
      return saveCampaignFn({
        data: {
          campaignId: activeCamp.id,
          name: campName,
          target_segment: segment,
          status: campStatus,
          sender_name: senderName,
          sender_role: senderRole,
          founder_pitch_kb: pitchKb,
          pitch_deck_url: pitchDeckUrl.trim() || null,
          calendar_booking_url: calendarUrl.trim() || null,
          founder_wa_phone: founderWaPhone.trim() || null,
          delivery_channel: deliveryChannel,
          daily_send_limit: dailyLimit,
          min_gap_minutes: minGap,
          max_gap_minutes: maxGap,
          active_hour_start_wib: hourStart,
          active_hour_end_wib: hourEnd,
          followup_1_delay_days: f1Days,
          followup_2_delay_days: f2Days,
          require_approval: requireApproval,
          kill_switch: killSwitch,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Pengaturan Kampanye Outreach & Founder Pitch KB tersimpan.");
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
    onError: () => toast.error("Gagal menyimpan pengaturan kampanye."),
  });

  const addLeadsMut = useMutation({
    mutationFn: () => {
      if (!activeCamp) throw new Error("Kampanye belum tersedia.");
      return addLeadsFn({
        data: {
          campaignId: activeCamp.id,
          mode: intakeMode,
          ...(intakeMode === "single"
            ? {
                single: {
                  email: leadEmail,
                  full_name: leadName,
                  company: leadCompany,
                  role_title: leadRole,
                  lead_type: leadType,
                  focus_thesis: leadFocus,
                  website_url: leadWebsite.trim() || null,
                },
              }
            : intakeMode === "csv"
              ? { csvText }
              : { spreadsheetId, sheetRange }),
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${res.addedCount} lead baru ditambahkan ke CRM Outreach.`);
        setLeadEmail("");
        setLeadEmailTouched(false);
        setLeadName("");
        setLeadCompany("");
        setLeadRole("");
        setLeadFocus("");
        setLeadWebsite("");
        setCsvText("");
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
    onError: () => toast.error("Gagal menambahkan lead."),
  });

  const genPitchMut = useMutation({
    mutationFn: (ids: string[]) => generatePitchFn({ data: { leadIds: ids.slice(0, 10) } }),
    onSuccess: (res) => {
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(
          `Pitch personal selesai untuk ${res.generated} lead${res.blocked > 0 ? ` (${res.blocked} perlu perbaikan guard anti-spam)` : ""}.`,
        );
        setSelectedLeadIds([]);
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
    onError: () => toast.error("Gagal menghasilkan pitch personal."),
  });

  const approveMut = useMutation({
    mutationFn: (ids: string[]) => {
      if (!activeCamp) throw new Error("Kampanye belum tersedia.");
      return approveLeadsFn({ data: { campaignId: activeCamp.id, leadIds: ids.slice(0, 30) } });
    },
    onSuccess: (res) => {
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(`${res.approvedCount} lead disetujui & dijadwalkan bertahap ke antrean Drip.`);
        setSelectedLeadIds([]);
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
    onError: () => toast.error("Gagal menyetujui antrean lead."),
  });

  const editLeadMut = useMutation({
    mutationFn: () => {
      if (!editingLead) throw new Error("Lead tidak dipilih.");
      return updateLeadFn({
        data: {
          leadId: editingLead.id,
          email_subject: editSubject,
          email_body: editBody,
          followup_1_body: editF1,
          followup_2_body: editF2,
        },
      });
    },
    onSuccess: (res) => {
      if (!res.ok) toast.error(res.error);
      else {
        toast.success(
          res.guard.passed
            ? "Draf email diperbarui dan lolos Anti-Spam Guard."
            : "Draf disimpan, tetapi masih ada peringatan Anti-Spam Guard.",
        );
        setEditingLead(null);
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
  });

  const dripMut = useMutation({
    mutationFn: (ignoreBusinessHours: boolean) =>
      runDripFn({ data: { campaignId: activeCamp?.id, ignoreBusinessHours } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.sentCount > 0 || res.draftedCount > 0) {
        toast.success(`Eksekusi Drip: ${res.sentCount} terkirim, ${res.draftedCount} disimpan ke Gmail Draft.`);
      } else if (res.skippedReasons.length > 0) {
        toast.info(res.skippedReasons[0]);
      } else {
        toast.info("Belum ada lead jatuh tempo di antrean kirim saat ini.");
      }
      void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
    },
    onError: () => toast.error("Gagal memproses antrean drip."),
  });

  const syncRepliesMut = useMutation({
    mutationFn: () => syncRepliesFn({ data: { campaignId: activeCamp?.id } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(
          `Pemindaian ${res.checkedLeads} thread selesai: ${res.repliesDetected} balasan baru, ${res.suppressedOptOuts} opt-out otomatis dihentikan.`,
        );
      }
      void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
    },
    onError: () => toast.error("Gagal memeriksa balasan Gmail."),
  });

  const suppressMut = useMutation({
    mutationFn: () =>
      addSuppressionFn({
        data: {
          email: suppressEmail,
          reason: "manual_block",
          note: suppressNote.trim() || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Email ditambahkan permanen ke Suppression List.");
        setSuppressEmail("");
        setSuppressNote("");
        void qc.invalidateQueries({ queryKey: ["founder-os-overview"] });
      }
    },
  });

  function openEditDialog(lead: Record<string, any>) {
    setEditingLead(lead);
    setEditSubject(lead.email_subject ?? "");
    setEditBody(lead.email_body ?? "");
    setEditF1(lead.followup_1_body ?? "");
    setEditF2(lead.followup_2_body ?? "");
  }

  function toggleLeadSelection(id: string) {
    setSelectedLeadIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  if (!activeCamp) {
    return (
      <StudioEmptyState
        title="Kampanye Outreach belum tersedia"
        description="Terapkan migrasi 20261218020000_studio_composio_founder_os.sql untuk mengaktifkan CRM Investor & Client Outreach."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Banner status Gmail Composio & Kontrol Cepat Drip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <StudioStatusBadge
            label={gmailConnected ? "Composio Gmail Aktif" : "Gmail Belum Terhubung di Tab Composio"}
            tone={gmailConnected ? "success" : "warning"}
          />
          <StudioStatusBadge
            label={`Terkirim hari ini: ${sentTodayCount} / ${dailyLimit}`}
            tone={sentTodayCount >= dailyLimit ? "warning" : "primary"}
          />
          <StudioStatusBadge
            label={killSwitch ? "Kill-Switch Aktif" : campStatus === "active" ? "Drip Aktif" : `Status: ${campStatus}`}
            tone={killSwitch ? "danger" : campStatus === "active" ? "success" : "neutral"}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={syncRepliesMut.isPending}
            onClick={() => syncRepliesMut.mutate()}
            className="gap-1.5"
          >
            <RefreshCw className={cn("size-3.5", syncRepliesMut.isPending && "animate-spin")} aria-hidden="true" />
            Cek Balasan Gmail
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={dripMut.isPending || killSwitch || campStatus !== "active"}
            onClick={() => dripMut.mutate(false)}
            className="gap-1.5"
          >
            <Send className="size-3.5" aria-hidden="true" />
            Proses Antrean Drip (Jam WIB)
          </Button>
        </div>
      </div>

      {/* Balasan Investor / Klien Masuk (Priority Box) */}
      {repliedLeads.length > 0 ? (
        <section className="rounded-xl border border-primary/40 bg-primary/5 p-5">
          <div className="flex items-center gap-2">
            <Inbox className="size-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-foreground">
              Balasan Masuk ({repliedLeads.length}) - Follow-up Otomatis Dihentikan
            </h2>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            {repliedLeads.map((lead) => (
              <div key={lead.id} className="rounded-lg border border-border bg-card p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-foreground">
                    {lead.full_name} {lead.company ? `(${lead.company})` : ""}
                  </p>
                  <span className="font-mono text-[11px] text-muted-foreground">{lead.email}</span>
                </div>
                <p className="mt-2 rounded bg-muted/40 p-2 text-foreground">"{lead.reply_snippet}"</p>
                {lead.suggested_reply ? (
                  <div className="mt-2.5 flex items-start justify-between gap-2 border-t border-border pt-2">
                    <p className="text-[11px] text-muted-foreground">{lead.suggested_reply}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 gap-1 px-2 text-[11px]"
                      onClick={() => {
                        void navigator.clipboard.writeText(lead.suggested_reply);
                        toast.success("Saran balasan disalin.");
                      }}
                    >
                      <Copy className="size-3" aria-hidden="true" /> Salin
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Grid 2 Kolom: Intake Lead + Lead CRM */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Form Tambah / Impor Lead */}
        <section className="rounded-xl border border-border bg-card p-5 xl:col-span-4">
          <h2 className="font-display text-base font-semibold text-foreground">
            Intake Lead Investor & Klien
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Tambahkan prospek terkurasi satu per satu, tempel CSV, atau tarik langsung dari Google Sheets via Composio.
          </p>

          <div className="mt-3 flex gap-1.5">
            {(
              [
                ["single", "1 Lead", Plus],
                ["csv", "Bulk CSV", Upload],
                ["google_sheets", "Google Sheets", FileSpreadsheet],
              ] as const
            ).map(([m, label, Icon]) => (
              <button
                key={m}
                type="button"
                onClick={() => setIntakeMode(m)}
                className={cn(
                  "inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors",
                  intakeMode === m
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              addLeadsMut.mutate();
            }}
            className="mt-4 space-y-3"
          >
            {intakeMode === "single" ? (
              <>
                <div>
                  <label htmlFor="lead-email" className="block text-xs font-medium text-foreground">
                    Email Target
                  </label>
                  <p id="lead-email-hint" className="text-[11px] text-muted-foreground">
                    Format: partner@ventures.com
                  </p>
                  <Input
                    id="lead-email"
                    type="email"
                    required
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    onBlur={() => setLeadEmailTouched(true)}
                    aria-invalid={leadEmailInvalid ? "true" : "false"}
                    aria-describedby={leadEmailInvalid ? "lead-email-hint lead-email-err" : "lead-email-hint"}
                    placeholder="partner@fund.com"
                    className="mt-1 h-9 text-xs user-invalid:border-destructive"
                  />
                  {leadEmailInvalid ? (
                    <p id="lead-email-err" className="mt-1 text-[11px] text-destructive">
                      Masukkan alamat email yang valid, misalnya nama@perusahaan.com.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="lead-name" className="block text-xs font-medium text-foreground">
                      Nama Lengkap
                    </label>
                    <Input
                      id="lead-name"
                      required
                      value={leadName}
                      onChange={(e) => setLeadName(e.target.value)}
                      placeholder="Andi Wijaya"
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="lead-company" className="block text-xs font-medium text-foreground">
                      Fund / Perusahaan
                    </label>
                    <Input
                      id="lead-company"
                      value={leadCompany}
                      onChange={(e) => setLeadCompany(e.target.value)}
                      placeholder="Nusantara Ventures"
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="lead-role" className="block text-xs font-medium text-foreground">
                      Jabatan
                    </label>
                    <Input
                      id="lead-role"
                      value={leadRole}
                      onChange={(e) => setLeadRole(e.target.value)}
                      placeholder="Principal / Angel"
                      className="mt-1 h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="lead-type" className="block text-xs font-medium text-foreground">
                      Tipe Target
                    </label>
                    <select
                      id="lead-type"
                      value={leadType}
                      onChange={(e) => setLeadType(e.target.value as "investor" | "client" | "partner")}
                      className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                    >
                      <option value="investor">Investor / VC / Angel</option>
                      <option value="client">Klien Proyek Enterprise</option>
                      <option value="partner">Mitra Strategis</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="lead-focus" className="block text-xs font-medium text-foreground">
                    Fokus Investasi / Proyek
                  </label>
                  <Input
                    id="lead-focus"
                    value={leadFocus}
                    onChange={(e) => setLeadFocus(e.target.value)}
                    placeholder="Fintech, marketplace digital, creator economy SEA"
                    className="mt-1 h-9 text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="lead-website" className="block text-xs font-medium text-foreground">
                    Website / LinkedIn (HTTPS, Opsional)
                  </label>
                  <Input
                    id="lead-website"
                    type="url"
                    value={leadWebsite}
                    onChange={(e) => setLeadWebsite(e.target.value)}
                    placeholder="https://linkedin.com/in/..."
                    className="mt-1 h-9 text-xs user-invalid:border-destructive"
                  />
                </div>
              </>
            ) : intakeMode === "csv" ? (
              <div>
                <label htmlFor="lead-csv" className="block text-xs font-medium text-foreground">
                  Tempel Data CSV (maks 200 baris)
                </label>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Header: email,full_name,company,role_title,lead_type,focus_thesis,website_url
                </p>
                <Textarea
                  id="lead-csv"
                  rows={7}
                  required
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={"email,full_name,company,role_title,lead_type,focus_thesis\nandi@fund.id,Andi Wijaya,Nusantara VC,Principal,investor,Marketplace & Fintech SEA"}
                  className="mt-1.5 font-mono text-[11px]"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="sheet-id" className="block text-xs font-medium text-foreground">
                    Google Spreadsheet ID (Composio)
                  </label>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Ambil ID di antara /d/ dan /edit pada URL Google Sheets Anda.
                  </p>
                  <Input
                    id="sheet-id"
                    required
                    value={spreadsheetId}
                    onChange={(e) => setSpreadsheetId(e.target.value)}
                    placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms"
                    className="mt-1 h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="sheet-range" className="block text-xs font-medium text-foreground">
                    Rentang Sheet
                  </label>
                  <Input
                    id="sheet-range"
                    value={sheetRange}
                    onChange={(e) => setSheetRange(e.target.value)}
                    placeholder="Sheet1!A1:G200"
                    className="mt-1 h-9 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            <Button type="submit" size="sm" disabled={addLeadsMut.isPending} className="w-full gap-1.5">
              <Plus className="size-3.5" aria-hidden="true" />
              {addLeadsMut.isPending ? "Memproses..." : "Tambahkan ke CRM Outreach"}
            </Button>
          </form>
        </section>

        {/* Tabel CRM Lead & Aksi Batch */}
        <section className="rounded-xl border border-border bg-card p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                CRM Prospek & Antrean Drip ({campaignLeads.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Centang prospek → Buat Pitch Personal (9Router + Anti-Spam Guard) → Tinjau & Setujui → Drip Gmail otomatis.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Filter status prospek"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="all">Semua status</option>
                <option value="new">Baru</option>
                <option value="drafted">Draf AI</option>
                <option value="approved">Disetujui (Antrean Drip)</option>
                <option value="gmail_draft">Gmail Draft</option>
                <option value="sent">Terkirim</option>
                <option value="replied">Membalas</option>
                <option value="suppressed">Suppressed</option>
              </select>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selectedLeadIds.length === 0 || genPitchMut.isPending}
                onClick={() => genPitchMut.mutate(selectedLeadIds)}
                className="h-8 gap-1 text-xs"
              >
                <Play className="size-3" aria-hidden="true" />
                Buat Pitch ({selectedLeadIds.length})
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={selectedLeadIds.length === 0 || approveMut.isPending}
                onClick={() => approveMut.mutate(selectedLeadIds)}
                className="h-8 gap-1 text-xs"
              >
                <CheckCircle2 className="size-3" aria-hidden="true" />
                Setujui Drip ({selectedLeadIds.length})
              </Button>
            </div>
          </div>

          {campaignLeads.length === 0 ? (
            <div className="mt-4">
              <StudioEmptyState
                title="Belum ada prospek pada filter ini"
                description="Tambahkan calon investor atau klien proyek lewat panel di samping untuk memulai pipeline pitch personal."
              />
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="outreach-leads-caption"
              className="mt-4 overflow-x-auto rounded-lg border border-border"
            >
              <table className="w-full min-w-[680px] border-collapse text-start text-xs">
                <caption id="outreach-leads-caption" className="sr-only">
                  Daftar prospek investor dan klien outreach beserta status email dan draf pitch
                </caption>
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/60 text-[11px] text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-9 px-3 py-2.5">
                      <span className="sr-only">Pilih</span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-start font-semibold">Prospek</th>
                    <th scope="col" className="px-3 py-2.5 text-start font-semibold">Status</th>
                    <th scope="col" className="px-3 py-2.5 text-start font-semibold">Subjek / Guard</th>
                    <th scope="col" className="px-3 py-2.5 text-end font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {campaignLeads.map((lead) => {
                    const checked = selectedLeadIds.includes(lead.id);
                    const spamCheck = (lead.spam_check_json ?? {}) as { passed?: boolean; wordCount?: number };
                    return (
                      <tr key={lead.id} className="hover:bg-muted/25">
                        <td className="px-3 py-2.5 align-top">
                          <input
                            type="checkbox"
                            aria-label={`Pilih ${lead.full_name}`}
                            checked={checked}
                            onChange={() => toggleLeadSelection(lead.id)}
                            className="mt-0.5 size-4 rounded border-border accent-primary"
                          />
                        </td>
                        <th scope="row" className="px-3 py-2.5 align-top text-start font-normal">
                          <p className="font-semibold text-foreground">
                            {lead.full_name}
                            {lead.company ? ` · ${lead.company}` : ""}
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground">{lead.email}</p>
                          {lead.focus_thesis ? (
                            <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                              {lead.focus_thesis}
                            </p>
                          ) : null}
                        </th>
                        <td className="px-3 py-2.5 align-top">
                          <StudioStatusBadge
                            label={lead.status}
                            tone={LEAD_STATUS_TONE[lead.status] ?? "neutral"}
                          />
                          {lead.next_send_at ? (
                            <p className="mt-1 text-[10.5px] text-muted-foreground">
                              Jadwal: {new Date(lead.next_send_at).toLocaleString("id-ID")}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {lead.email_subject ? (
                            <>
                              <p className="line-clamp-1 font-medium text-foreground">{lead.email_subject}</p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {spamCheck.wordCount ? `${spamCheck.wordCount} kata · ` : ""}
                                {spamCheck.passed === false ? "Perlu cek guard" : "Anti-Spam OK"}
                              </p>
                            </>
                          ) : (
                            <span className="text-muted-foreground">Belum dibuat pitch</span>
                          )}
                          {lead.last_error ? (
                            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-destructive">
                              <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />
                              <span className="line-clamp-1">{lead.last_error}</span>
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-end align-top">
                          <div className="inline-flex items-center gap-1">
                            {lead.status === "new" ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={genPitchMut.isPending}
                                onClick={() => genPitchMut.mutate([lead.id])}
                                className="h-7 px-2 text-[11px]"
                              >
                                Buat Pitch
                              </Button>
                            ) : null}
                            {lead.email_body ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => openEditDialog(lead)}
                                className="h-7 gap-1 px-2 text-[11px]"
                              >
                                <Edit3 className="size-3" aria-hidden="true" />
                                Tinjau
                              </Button>
                            ) : null}
                            {lead.status === "drafted" ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={approveMut.isPending}
                                onClick={() => approveMut.mutate([lead.id])}
                                className="h-7 px-2 text-[11px]"
                              >
                                Setujui
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Pengaturan Founder Pitch KB, Drip Warm-Up & Suppression List */}
      <div className="grid gap-6 xl:grid-cols-12">
        <section className="rounded-xl border border-border bg-card p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                Founder Pitch Knowledge Base & Pengaman Reputasi Domain
              </h2>
              <p className="text-xs text-muted-foreground">
                9Router hanya boleh memakai fakta di bawah saat menulis email pitch. Batas warm-up keras maksimal 30 email/hari.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={killSwitch ? "destructive" : "outline"}
              onClick={() => setKillSwitch((v) => !v)}
              className="gap-1.5"
            >
              <PauseCircle className="size-3.5" aria-hidden="true" />
              {killSwitch ? "Kill-Switch AKTIF (Klik Buka)" : "Aktifkan Kill-Switch"}
            </Button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveCampMut.mutate();
            }}
            className="mt-4 space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="camp-name" className="block text-xs font-medium text-foreground">
                  Nama Kampanye
                </label>
                <Input
                  id="camp-name"
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label htmlFor="camp-status" className="block text-xs font-medium text-foreground">
                  Status Drip Otomatis
                </label>
                <select
                  id="camp-status"
                  value={campStatus}
                  onChange={(e) => setCampStatus(e.target.value as "draft" | "active" | "paused" | "completed")}
                  className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="paused">Dijeda (Paused)</option>
                  <option value="active">Aktif (Jalan Otomatis Jam WIB)</option>
                  <option value="draft">Draft</option>
                  <option value="completed">Selesai</option>
                </select>
              </div>
              <div>
                <label htmlFor="camp-delivery" className="block text-xs font-medium text-foreground">
                  Mode Kirim Composio Gmail
                </label>
                <select
                  id="camp-delivery"
                  value={deliveryChannel}
                  onChange={(e) =>
                    setDeliveryChannel(e.target.value as "composio_gmail" | "composio_gmail_draft")
                  }
                  className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="composio_gmail">Kirim Langsung Bertahap (Gmail Send)</option>
                  <option value="composio_gmail_draft">Simpan ke Gmail Draft (Review Manual)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="founder-kb" className="block text-xs font-medium text-foreground">
                Fakta Terverifikasi Founder Pitch KB (Ebrystore)
              </label>
              <Textarea
                id="founder-kb"
                rows={5}
                value={pitchKb}
                onChange={(e) => setPitchKb(e.target.value)}
                className="mt-1 text-xs leading-relaxed"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="pitch-deck-url" className="block text-xs font-medium text-foreground">
                  URL Pitch Deck (Google Drive HTTPS)
                </label>
                <Input
                  id="pitch-deck-url"
                  type="url"
                  value={pitchDeckUrl}
                  onChange={(e) => setPitchDeckUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="mt-1 h-9 text-xs user-invalid:border-destructive"
                />
              </div>
              <div>
                <label htmlFor="calendar-url" className="block text-xs font-medium text-foreground">
                  URL Booking Google Calendar (15 mnt)
                </label>
                <Input
                  id="calendar-url"
                  type="url"
                  value={calendarUrl}
                  onChange={(e) => setCalendarUrl(e.target.value)}
                  placeholder="https://calendar.app.google/..."
                  className="mt-1 h-9 text-xs user-invalid:border-destructive"
                />
              </div>
              <div>
                <label htmlFor="wa-alert-phone" className="block text-xs font-medium text-foreground">
                  WA Alert Balasan Investor (OpenWA)
                </label>
                <Input
                  id="wa-alert-phone"
                  value={founderWaPhone}
                  onChange={(e) => setFounderWaPhone(e.target.value)}
                  placeholder="6281234567890"
                  className="mt-1 h-9 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-5">
              <div>
                <label htmlFor="daily-limit" className="block text-xs font-medium text-foreground">
                  Maks/Hari (1-30)
                </label>
                <Input
                  id="daily-limit"
                  type="number"
                  min={1}
                  max={30}
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(Number(e.target.value))}
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label htmlFor="min-gap" className="block text-xs font-medium text-foreground">
                  Jeda Min (mnt)
                </label>
                <Input
                  id="min-gap"
                  type="number"
                  min={2}
                  max={30}
                  value={minGap}
                  onChange={(e) => setMinGap(Number(e.target.value))}
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label htmlFor="max-gap" className="block text-xs font-medium text-foreground">
                  Jeda Maks (mnt)
                </label>
                <Input
                  id="max-gap"
                  type="number"
                  min={3}
                  max={60}
                  value={maxGap}
                  onChange={(e) => setMaxGap(Number(e.target.value))}
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label htmlFor="hour-start" className="block text-xs font-medium text-foreground">
                  Mulai (WIB)
                </label>
                <Input
                  id="hour-start"
                  type="number"
                  min={6}
                  max={20}
                  value={hourStart}
                  onChange={(e) => setHourStart(Number(e.target.value))}
                  className="mt-1 h-9 text-xs"
                />
              </div>
              <div>
                <label htmlFor="hour-end" className="block text-xs font-medium text-foreground">
                  Selesai (WIB)
                </label>
                <Input
                  id="hour-end"
                  type="number"
                  min={8}
                  max={22}
                  value={hourEnd}
                  onChange={(e) => setHourEnd(Number(e.target.value))}
                  className="mt-1 h-9 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  className="size-4 accent-primary"
                />
                Wajib persetujuan Founder sebelum email masuk antrean kirim
              </label>

              <Button type="submit" size="sm" disabled={saveCampMut.isPending} className="gap-1.5">
                <Save className="size-3.5" aria-hidden="true" />
                Simpan Pengaturan Kampanye
              </Button>
            </div>
          </form>
        </section>

        {/* Suppression List Global */}
        <section className="rounded-xl border border-border bg-card p-5 xl:col-span-4">
          <div className="flex items-center gap-2">
            <Ban className="size-4 text-destructive" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-foreground">
              Suppression List ({suppressions.length})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Alamat email di sini diblokir permanen dari seluruh kampanye (opt-out, bounce, atau balasan skip).
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              suppressMut.mutate();
            }}
            className="mt-3 space-y-2"
          >
            <Input
              type="email"
              required
              value={suppressEmail}
              onChange={(e) => setSuppressEmail(e.target.value)}
              placeholder="email-blokir@domain.com"
              className="h-9 text-xs"
            />
            <Input
              value={suppressNote}
              onChange={(e) => setSuppressNote(e.target.value)}
              placeholder="Alasan singkat (opsional)"
              className="h-9 text-xs"
            />
            <Button type="submit" size="sm" variant="outline" disabled={suppressMut.isPending} className="w-full gap-1.5">
              <Ban className="size-3.5" aria-hidden="true" />
              Blokir Permanen
            </Button>
          </form>

          <ul className="mt-4 max-h-56 space-y-1.5 overflow-y-auto border-t border-border pt-3 text-xs">
            {suppressions.length === 0 ? (
              <li className="text-muted-foreground">Belum ada alamat pada Suppression List.</li>
            ) : (
              suppressions.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/35 px-2.5 py-1.5">
                  <span className="truncate font-mono text-[11px] text-foreground">{s.email}</span>
                  <StudioStatusBadge label={s.reason} tone="danger" />
                </li>
              ))
            )}
          </ul>
        </section>
      </div>

      {/* Modal Tinjau & Edit Draf Email Pitch */}
      <Dialog open={Boolean(editingLead)} onOpenChange={(open) => !open && setEditingLead(null)}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl max-h-[88dvh] grid-cols-[minmax(0,1fr)]">
          <DialogHeader className="min-w-0 pr-6 text-left">
            <DialogTitle className="flex items-center gap-2">
              <Mail className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 break-words">Tinjau & Edit Pitch Personal: {editingLead?.full_name}</span>
            </DialogTitle>
            <DialogDescription className="break-all">
              {editingLead?.email} · {editingLead?.company || "Prospek"}
            </DialogDescription>
          </DialogHeader>

          <div className="min-w-0 max-h-[65dvh] space-y-3 overflow-y-auto overscroll-contain pe-1">
            {editingLead?.research_angle ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                <p className="font-semibold text-foreground">Sudut Pendekatan (Skill 1):</p>
                <p className="mt-0.5 text-muted-foreground">{editingLead.research_angle}</p>
              </div>
            ) : null}

            <div>
              <label htmlFor="edit-subj" className="block text-xs font-medium text-foreground">
                Subjek Email
              </label>
              <Input
                id="edit-subj"
                value={editSubject}
                onChange={(e) => setEditSubject(e.target.value)}
                className="mt-1 text-xs"
              />
            </div>

            <div>
              <label htmlFor="edit-body" className="block text-xs font-medium text-foreground">
                Isi Email Utama
              </label>
              <Textarea
                id="edit-body"
                rows={7}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
                className="mt-1 text-xs leading-relaxed"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="edit-f1" className="block text-xs font-medium text-foreground">
                  Follow-up #1 (Hari +{f1Days})
                </label>
                <Textarea
                  id="edit-f1"
                  rows={4}
                  value={editF1}
                  onChange={(e) => setEditF1(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <label htmlFor="edit-f2" className="block text-xs font-medium text-foreground">
                  Follow-up #2 (Hari +{f2Days})
                </label>
                <Textarea
                  id="edit-f2"
                  rows={4}
                  value={editF2}
                  onChange={(e) => setEditF2(e.target.value)}
                  className="mt-1 text-xs"
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditingLead(null)}>
              Batal
            </Button>
            <Button type="button" disabled={editLeadMut.isPending} onClick={() => editLeadMut.mutate()}>
              Simpan & Cek Anti-Spam
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
