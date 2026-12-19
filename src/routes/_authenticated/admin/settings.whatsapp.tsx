import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  LogOut,
  MessageSquare,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Shuffle,
  Square,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminTableEmptyRow,
  ForbiddenState,
  StatStrip,
  StatusTabs,
  useCan,
} from "@/components/admin/admin-ui";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { WaCommerceTab } from "@/components/admin/whatsapp/WaCommerceTab";
import { WaSocialReceiptTab } from "@/components/admin/whatsapp/WaSocialReceiptTab";
import { loadWaCommerceAdmin } from "@/lib/wa-commerce-admin.functions";
import {
  controlWhatsAppSession,
  loadWhatsAppAdmin,
  resendWhatsAppDelivery,
  saveWhatsAppConfig,
  sendTestWhatsApp,
  type WaDispatchLogRowDTO,
} from "@/lib/wa-admin.functions";
import {
  DEFAULT_WA_TEMPLATES,
  WA_EVENT_META,
  WA_TEMPLATE_VARIABLES,
  formatDigitalDeliverySnippet,
  renderWhatsAppTemplate,
  type WaTemplateKey,
} from "@/lib/whatsapp-openwa.shared";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/settings/whatsapp")({
  head: () => ({ meta: [{ title: "WhatsApp Gateway (OpenWA) | Admin Ebrystore" }] }),
  component: WhatsAppGatewaySettingsPage,
});

type MainTab = "connection" | "templates" | "logs" | "commerce" | "social-receipt";

const MAIN_TABS: Array<{ id: MainTab; label: string }> = [
  { id: "connection", label: "Koneksi & Pairing" },
  { id: "templates", label: "Aturan & 11 Template" },
  { id: "logs", label: "Tes & Log Pengiriman" },
  { id: "commerce", label: "WA Commerce & CS" },
  { id: "social-receipt", label: "Auto-Struk Instagram" },
];

const EVENT_LABELS: Record<string, string> = Object.fromEntries(
  WA_EVENT_META.map((item) => [item.event, item.label]),
);

const PREVIEW_SEEDS = [
  { id: "var-1", label: "Variasi #1", seed: "preview-order-alpha-101" },
  { id: "var-2", label: "Variasi #2", seed: "preview-order-bravo-202" },
  { id: "var-3", label: "Variasi #3", seed: "preview-order-charlie-303" },
  { id: "var-4", label: "Variasi #4", seed: "preview-order-delta-404" },
] as const;

const SESSION_BADGE: Record<string, { label: string; cls: string }> = {
  ready: {
    label: "Terhubung (Siap Kirim)",
    cls: "border-success/35 bg-success/10 text-success",
  },
  qr_ready: {
    label: "Menunggu Scan QR / Pairing",
    cls: "border-warning/40 bg-warning/10 text-warning-foreground dark:text-warning",
  },
  initializing: {
    label: "Menyiapkan Sesi...",
    cls: "border-info/40 bg-info/10 text-info",
  },
  authenticating: {
    label: "Memverifikasi Perangkat...",
    cls: "border-info/40 bg-info/10 text-info",
  },
  disconnected: {
    label: "Terputus",
    cls: "border-border bg-muted text-muted-foreground",
  },
  action_required: {
    label: "Perlu Tindakan Admin",
    cls: "border-destructive/40 bg-destructive/10 text-destructive",
  },
  failed: {
    label: "Gagal",
    cls: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

type TemplateStateMap = Record<WaTemplateKey, string>;
type ToggleStateMap = Record<WaTemplateKey, boolean>;

const DEFAULT_TOGGLES: ToggleStateMap = {
  order_awaiting_payment: true,
  order_cancelled: true,
  order_paid: true,
  digital_ready: true,
  service_delivered: true,
  seller_new_order: true,
  service_revision: true,
  order_completed: true,
  topup_paid: true,
  po_quoted: true,
  refund_completed: true,
};

function WhatsAppGatewaySettingsPage() {
  const qc = useQueryClient();
  const canManage = useCan("settings.manage");
  const fetchAdmin = useServerFn(loadWhatsAppAdmin);
  const fetchCommerce = useServerFn(loadWaCommerceAdmin);
  const saveCfgFn = useServerFn(saveWhatsAppConfig);
  const sessionFn = useServerFn(controlWhatsAppSession);
  const testSendFn = useServerFn(sendTestWhatsApp);
  const resendFn = useServerFn(resendWhatsAppDelivery);

  const [tab, setTab] = useState<MainTab>("connection");
  const [logFilter, setLogFilter] = useState<"all" | "sent" | "failed" | "skipped">("all");
  const [statusNote, setStatusNote] = useState<string>("");

  // Form konfigurasi
  const [enabled, setEnabled] = useState(false);
  const [sessionName, setSessionName] = useState("ebrystore-order");
  const [sendCredentialsInWa, setSendCredentialsInWa] = useState(true);
  const [toggles, setToggles] = useState<ToggleStateMap>(DEFAULT_TOGGLES);
  const [templates, setTemplates] = useState<TemplateStateMap>({ ...DEFAULT_WA_TEMPLATES });
  const [activeEditorKey, setActiveEditorKey] = useState<WaTemplateKey>("order_awaiting_payment");
  const [previewVariantIdx, setPreviewVariantIdx] = useState<number>(0);
  const [hydratedAt, setHydratedAt] = useState<string>("");

  // Pairing & test forms
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [liveQr, setLiveQr] = useState<string | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState(
    "Halo! Ini pesan uji coba dari WhatsApp Gateway OpenWA Ebrystore. Notifikasi pesanan dan pengiriman produk otomatis siap digunakan.",
  );

  const adminQ = useQuery({
    queryKey: ["admin-whatsapp-gateway"],
    queryFn: () => fetchAdmin({}),
    refetchInterval: (query) => {
      const snap = query.state.data;
      if (!snap || snap.forbidden) return false;
      const st = snap.session?.status;
      return st === "qr_ready" || st === "initializing" || st === "authenticating" ? 4_000 : 20_000;
    },
  });

  const commerceQ = useQuery({
    queryKey: ["admin-wa-commerce"],
    queryFn: () => fetchCommerce({}),
    enabled: tab === "commerce" || tab === "social-receipt",
    refetchInterval: (query) => {
      if (tab !== "commerce" && tab !== "social-receipt") return false;
      const snap = query.state.data;
      if (!snap || snap.forbidden) return false;
      return snap.csSession?.status === "qr_ready" ? 4_000 : 20_000;
    },
  });

  useEffect(() => {
    const d = adminQ.data;
    if (!d || d.forbidden) return;
    if (d.qrCode) setLiveQr(d.qrCode);
    if (d.session?.status === "ready") {
      setLiveQr(null);
      setPairingCode(null);
    }
    if (d.config.updated_at !== hydratedAt) {
      setEnabled(d.config.enabled);
      setSessionName(d.config.session_name);
      setSendCredentialsInWa(d.config.send_credentials_in_wa);
      setToggles({
        order_awaiting_payment: d.config.send_on_order_awaiting_payment,
        order_cancelled: d.config.send_on_order_cancelled,
        order_paid: d.config.send_on_order_paid,
        digital_ready: d.config.send_on_digital_ready,
        service_delivered: d.config.send_on_service_delivered,
        seller_new_order: d.config.send_on_seller_new_order,
        service_revision: d.config.send_on_service_revision,
        order_completed: d.config.send_on_order_completed,
        topup_paid: d.config.send_on_topup_paid,
        po_quoted: d.config.send_on_po_quoted,
        refund_completed: d.config.send_on_refund_completed,
      });
      setTemplates({
        order_awaiting_payment: d.config.template_order_awaiting_payment,
        order_cancelled: d.config.template_order_cancelled,
        order_paid: d.config.template_order_paid,
        digital_ready: d.config.template_digital_ready,
        service_delivered: d.config.template_service_delivered,
        seller_new_order: d.config.template_seller_new_order,
        service_revision: d.config.template_service_revision,
        order_completed: d.config.template_order_completed,
        topup_paid: d.config.template_topup_paid,
        po_quoted: d.config.template_po_quoted,
        refund_completed: d.config.template_refund_completed,
      });
      setHydratedAt(d.config.updated_at);
    }
  }, [adminQ.data, hydratedAt]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveCfgFn({
        data: {
          enabled,
          sessionName,
          sendOnOrderAwaitingPayment: toggles.order_awaiting_payment,
          sendOnOrderCancelled: toggles.order_cancelled,
          sendOnOrderPaid: toggles.order_paid,
          sendOnDigitalReady: toggles.digital_ready,
          sendOnServiceDelivered: toggles.service_delivered,
          sendOnSellerNewOrder: toggles.seller_new_order,
          sendOnServiceRevision: toggles.service_revision,
          sendOnOrderCompleted: toggles.order_completed,
          sendOnTopupPaid: toggles.topup_paid,
          sendOnPoQuoted: toggles.po_quoted,
          sendOnRefundCompleted: toggles.refund_completed,
          sendCredentialsInWa,
          templateOrderAwaitingPayment: templates.order_awaiting_payment,
          templateOrderCancelled: templates.order_cancelled,
          templateOrderPaid: templates.order_paid,
          templateDigitalReady: templates.digital_ready,
          templateServiceDelivered: templates.service_delivered,
          templateSellerNewOrder: templates.seller_new_order,
          templateServiceRevision: templates.service_revision,
          templateOrderCompleted: templates.order_completed,
          templateTopupPaid: templates.topup_paid,
          templatePoQuoted: templates.po_quoted,
          templateRefundCompleted: templates.refund_completed,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success("Pengaturan WhatsApp Gateway disimpan.");
      setStatusNote("Pengaturan WhatsApp Gateway berhasil diperbarui.");
      void qc.invalidateQueries({ queryKey: ["admin-whatsapp-gateway"] });
    },
    onError: (err) =>
      toast.error(toSafeUiErrorMessage(err, "Gagal menyimpan pengaturan WhatsApp Gateway.")),
  });

  const sessionMut = useMutation({
    mutationFn: (payload: {
      action: "connect" | "stop" | "logout" | "pairing_code";
      phoneNumber?: string;
    }) => sessionFn({ data: payload }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      if (res.qrCode) setLiveQr(res.qrCode);
      if (res.pairingCode) setPairingCode(res.pairingCode);
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-whatsapp-gateway"] });
    },
    onError: (err) =>
      toast.error(toSafeUiErrorMessage(err, "Gagal memproses aksi sesi WhatsApp.")),
  });

  const testMut = useMutation({
    mutationFn: () => testSendFn({ data: { phoneNumber: testPhone, message: testMsg } }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success(res.message);
      setStatusNote(res.message);
    },
    onError: (err) =>
      toast.error(toSafeUiErrorMessage(err, "Gagal mengirim pesan uji coba WhatsApp.")),
  });

  const resendMut = useMutation({
    mutationFn: (vars: { logId?: string; runSweep?: boolean }) => resendFn({ data: vars }),
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error);
        setStatusNote(res.error);
        return;
      }
      toast.success(res.message);
      setStatusNote(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-whatsapp-gateway"] });
    },
    onError: (err) =>
      toast.error(toSafeUiErrorMessage(err, "Gagal mengirim ulang antrean WhatsApp.")),
  });

  const activeMeta = useMemo(
    () =>
      WA_EVENT_META.find((m) => m.templateKey === activeEditorKey) ?? WA_EVENT_META[0]!,
    [activeEditorKey],
  );

  const previewRenderedMsg = useMemo(() => {
    const seedEntry = PREVIEW_SEEDS[previewVariantIdx % PREVIEW_SEEDS.length]!;
    const snippet = formatDigitalDeliverySnippet(
      [
        {
          productName: "Voucher Langganan Pro 1 Bulan",
          quantity: 1,
          deliveryMode: "code",
          codeKind: "code",
          codeValue: "EBRY-PRO-9821-ABCD",
          usageNotes: "Tukarkan kode di halaman aktivasi maksimal 24 jam setelah diterima.",
        },
      ],
      sendCredentialsInWa,
    );

    const sampleByTemplate: Record<WaTemplateKey, Record<string, string>> = {
      order_awaiting_payment: {
        buyer_name: "Febry",
        order_number: "EBS-20261207-4108",
        product_name: "Template UI Kit Dashboard",
        total: "Rp49.000",
        amount_due: "Rp49.000",
        deadline_line: "\nBatas waktu bayar: 7 Des 2026, 22.30 WIB",
        status_note: "Menunggu pelunasan QRIS atau Saldo Ebrystore.",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/8f14e45f-ceea-467a-a8f7-1029384756ab",
      },
      order_cancelled: {
        buyer_name: "Febry",
        order_number: "EBS-20261207-4108",
        product_name: "Template UI Kit Dashboard",
        total: "Rp49.000",
        amount_due: "Rp0",
        deadline_line: "",
        cancel_intro:
          "pembatalan pesanan *Template UI Kit Dashboard* sudah kami proses sesuai permintaanmu.",
        status_note:
          'Catatan pembatalan: "Ingin mengganti ke paket varian Pro". Tidak ada dana yang terpotong dari akunmu untuk pesanan ini.',
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/8f14e45f-ceea-467a-a8f7-1029384756ab",
      },
      order_paid: {
        buyer_name: "Febry",
        order_number: "EBS-20261207-4108",
        product_name: "Template UI Kit Dashboard",
        total: "Rp49.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note:
          "Sistem sedang menyiapkan akses produk digitalmu secara otomatis dan akan mengirimkannya ke WhatsApp ini begitu siap.",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/8f14e45f-ceea-467a-a8f7-1029384756ab",
      },
      digital_ready: {
        buyer_name: "Febry",
        order_number: "EBS-20261207-4108",
        product_name: "Voucher Langganan Pro 1 Bulan",
        total: "Rp49.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note: "",
        delivery_content: snippet,
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/8f14e45f-ceea-467a-a8f7-1029384756ab",
      },
      service_delivered: {
        buyer_name: "Febry",
        order_number: "EBS-20261207-5201",
        product_name: "Jasa Pembuatan Landing Page",
        total: "Rp250.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note: "",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/9b24e45f-ceea-467a-a8f7-1029384756cd",
      },
      seller_new_order: {
        buyer_name: "Citra",
        order_number: "EBS-20261207-5201",
        product_name: "Jasa Pembuatan Landing Page",
        total: "Rp250.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note:
          "Tinjau kebutuhan (requirements) pembeli dan mulai pengerjaan sesuai SLA agar dana Rekber lancar dicairkan.",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/seller/jasa-pesanan",
      },
      service_revision: {
        buyer_name: "Citra",
        order_number: "EBS-20261207-5201",
        product_name: "Jasa Pembuatan Landing Page",
        total: "Rp250.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note: "Kuota revisi terpakai: 1 dari 2. Tenggat pengerjaan: 9 Des 2026, 18.00 WIB.",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/seller/jasa-pesanan",
      },
      order_completed: {
        buyer_name: "Citra",
        order_number: "EBS-20261207-5201",
        product_name: "Jasa Pembuatan Landing Page",
        total: "Rp250.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note: "",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/seller/keuangan",
      },
      topup_paid: {
        buyer_name: "Febry",
        order_number: "TOP-20261207-0881",
        product_name: "Saldo Ebrystore",
        total: "Rp100.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note: "",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/saldo",
      },
      po_quoted: {
        buyer_name: "Febry",
        order_number: "PO-20261207-0034",
        product_name: "Sistem Kasir Web Custom",
        total: "Rp1.500.000",
        amount_due: "Rp450.000",
        deadline_line: "\nUang muka (DP 30%): *Rp450.000*",
        status_note: "",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/po/7c34e45f-ceea-467a-a8f7-1029384756ef",
      },
      refund_completed: {
        buyer_name: "Febry",
        order_number: "RFD-20261207-0019",
        product_name: "Pesanan EBS-20261206-3310",
        total: "Rp49.000",
        amount_due: "Rp0",
        deadline_line: "",
        status_note:
          "Terkait pesanan *EBS-20261206-3310* (nomor pengajuan *RFD-20261207-0019*).",
        delivery_content: "",
        order_url: "https://app.ebrystore.my.id/dashboard/pesanan/8f14e45f-ceea-467a-a8f7-1029384756ab",
      },
    };

    return renderWhatsAppTemplate(
      templates[activeEditorKey],
      sampleByTemplate[activeEditorKey],
      `${activeMeta.event}:${seedEntry.seed}`,
    );
  }, [activeEditorKey, activeMeta.event, previewVariantIdx, sendCredentialsInWa, templates]);

  const buyerEvents = useMemo(
    () => WA_EVENT_META.filter((m) => m.audience === "buyer"),
    [],
  );
  const sellerEvents = useMemo(
    () => WA_EVENT_META.filter((m) => m.audience === "seller"),
    [],
  );

  const refetchAdmin = () => {
    void adminQ.refetch();
  };

  if (adminQ.isPending) return <AdminLoading label="Memuat status WhatsApp Gateway (OpenWA)..." />;
  if (adminQ.error) {
    return (
      <div className="space-y-3">
        <AdminError message="Status WhatsApp Gateway gagal dimuat." />
        <Button type="button" variant="outline" size="sm" onClick={refetchAdmin}>
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Muat ulang
        </Button>
      </div>
    );
  }
  const data = adminQ.data;
  if (!data) {
    return (
      <div className="space-y-3">
        <AdminError message="Data WhatsApp Gateway tidak tersedia." />
        <Button type="button" variant="outline" size="sm" onClick={refetchAdmin}>
          <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
          Muat ulang
        </Button>
      </div>
    );
  }
  if (data.forbidden) return <ForbiddenState />;

  const sessionStatus = data.session?.status ?? "disconnected";
  const badgeMeta = SESSION_BADGE[sessionStatus] ?? SESSION_BADGE.disconnected;
  const filteredLogs: WaDispatchLogRowDTO[] =
    logFilter === "all" ? data.logs : data.logs.filter((l) => l.status === logFilter);

  function handleSaveForm(e: FormEvent) {
    e.preventDefault();
    const cleanSession = sessionName.trim();
    if (!/^[a-zA-Z0-9-]{3,50}$/.test(cleanSession)) {
      const msg = "Nama sesi harus 3 sampai 50 karakter (huruf, angka, atau tanda hubung).";
      toast.error(msg);
      setStatusNote(msg);
      return;
    }
    for (const meta of WA_EVENT_META) {
      const text = (templates[meta.templateKey] ?? "").trim();
      if (text.length < 10 || text.length > 2500) {
        const msg = `Template "${meta.label}" harus antara 10 sampai 2.500 karakter (saat ini ${text.length} karakter).`;
        setActiveEditorKey(meta.templateKey);
        toast.error(msg);
        setStatusNote(msg);
        return;
      }
    }
    saveMut.mutate();
  }

  function handlePairingSubmit(e: FormEvent) {
    e.preventDefault();
    sessionMut.mutate({ action: "pairing_code", phoneNumber: pairingPhone });
  }

  function handleTestSubmit(e: FormEvent) {
    e.preventDefault();
    testMut.mutate();
  }

  function setToggle(key: WaTemplateKey, value: boolean) {
    setToggles((prev) => ({ ...prev, [key]: value }));
  }

  function setTemplateText(key: WaTemplateKey, value: string) {
    setTemplates((prev) => ({ ...prev, [key]: value }));
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="WhatsApp Gateway (OpenWA)"
        description="Otomasi 11 notifikasi transaksi Pembeli dan Seller (mulai dari pengingat bayar saat pesanan dibuat, pembatalan interaktif, hingga pencairan dana Rekber) dengan variasi kata unik di setiap transaksi."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void adminQ.refetch()}
            disabled={adminQ.isFetching}
          >
            <RefreshCw
              className={cn("mr-1.5 size-4", adminQ.isFetching && "animate-spin")}
              aria-hidden="true"
            />
            Segarkan Status
          </Button>
        }
      />

      {/* Pengumuman status aksesibel untuk hasil aksi AJAX */}
      <div role="status" aria-live="polite" className="sr-only">
        {statusNote}
      </div>

      {!data.schemaReady ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="font-semibold text-warning-foreground dark:text-warning">
            Skema database WhatsApp Gateway belum aktif
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Hubungi admin teknis untuk mengaktifkan tabel konfigurasi dan log WhatsApp Gateway di
            database target.
          </p>
        </div>
      ) : !data.lifecycleSchemaReady ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <p className="font-semibold text-warning-foreground dark:text-warning">
            Pembaruan skema 11 event WhatsApp Gateway belum aktif
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Hubungi admin teknis untuk memperbarui skema siklus transaksi lengkap agar seluruh 11
            event (termasuk Menunggu Pembayaran, Pembatalan Pesanan, Pesanan Baru Seller, Revisi
            Jasa, Top-Up, PO, dan Refund) aktif penuh di database.
          </p>
        </div>
      ) : null}

      <StatStrip
        items={[
          {
            label: "Gateway VPS",
            value: data.health.ok ? "Aktif" : "Offline",
            hint: data.health.baseUrlLabel,
            tone: data.health.ok ? "success" : "danger",
          },
          {
            label: "Status Sesi WA",
            value: sessionStatus === "ready" ? "Terhubung" : badgeMeta.label,
            hint: data.session?.phone ? `Nomor: +${data.session.phone}` : "Belum ditautkan",
          },
          {
            label: "Pesan Terkirim",
            value: data.stats.sent,
            hint: `${data.stats.skipped} dilewati (tanpa WA / opt-out)`,
          },
          {
            label: "Gagal / Antre",
            value: `${data.stats.failed} / ${data.stats.pending}`,
            hint: "Retry otomatis maks 3x via cron",
            tone: data.stats.failed > 0 ? "warning" : "neutral",
          },
        ]}
      />

      <div
        role="tablist"
        aria-label="Navigasi Pengaturan WhatsApp Gateway"
        className="flex items-center gap-1 overflow-x-auto border-b border-border pb-px [scroll-snap-type:inline_proximity]"
        onKeyDown={(e) => {
          const idx = MAIN_TABS.findIndex((t) => t.id === tab);
          if (idx < 0) return;
          let nextIdx: number | null = null;
          if (e.key === "ArrowRight") nextIdx = (idx + 1) % MAIN_TABS.length;
          else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + MAIN_TABS.length) % MAIN_TABS.length;
          else if (e.key === "Home") nextIdx = 0;
          else if (e.key === "End") nextIdx = MAIN_TABS.length - 1;
          if (nextIdx !== null) {
            e.preventDefault();
            const nextTab = MAIN_TABS[nextIdx]!;
            setTab(nextTab.id);
            const btn = document.getElementById(`wa-tab-${nextTab.id}`);
            btn?.focus();
            btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
        }}
      >
        {MAIN_TABS.map((t) => {
          const selected = tab === t.id;
          return (
            <button
              key={t.id}
              id={`wa-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={(ev) => {
                setTab(t.id);
                ev.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className={cn(
                "relative flex-none scroll-ml-2 whitespace-nowrap px-3.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected
                  ? "text-foreground after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-primary after:content-['']"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: KONEKSI, QR CODE & 8-DIGIT PAIRING                         */}
      {/* ================================================================= */}
      {tab === "connection" ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-foreground">
                  Status Koneksi &amp; Tautan Perangkat
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Gateway berjalan terisolasi di <code>{data.health.baseUrlLabel}</code> (hanya dapat
                  diakses backend Ebrystore, bukan publik).
                </p>
              </div>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
                  badgeMeta.cls,
                )}
              >
                {sessionStatus === "ready" ? (
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                )}
                {badgeMeta.label}
              </span>
            </div>

            {data.session?.restriction ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                <p className="flex items-center gap-1.5 font-semibold">
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  Peringatan Pembatasan Akun WhatsApp
                </p>
                <p className="mt-1">
                  {data.session.restriction.message ||
                    "WhatsApp mendeteksi pembatasan sementara pada nomor ini. Hentikan pengiriman sementara."}
                </p>
              </div>
            ) : null}

            {data.session?.lastError ? (
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground dark:text-warning">
                <p className="font-semibold">Catatan Error Terakhir Sesi</p>
                <p className="mt-0.5 font-mono">{data.session.lastError}</p>
              </div>
            ) : null}

            <dl className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Nama Sesi OpenWA</dt>
                <dd className="mt-0.5 font-mono font-semibold text-foreground">
                  {data.session?.name ?? data.config.session_name}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Nomor Tertaut</dt>
                <dd className="mt-0.5 font-mono font-semibold text-foreground">
                  {data.session?.phone
                    ? `+${data.session.phone}${data.session.pushName ? ` (${data.session.pushName})` : ""}`
                    : "Belum ada perangkat tertaut"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Pengiriman Otomatis</dt>
                <dd className="mt-0.5 font-semibold text-foreground">
                  {data.config.enabled ? "Aktif" : "Nonaktif (Mode Siaga)"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Terakhir Terhubung</dt>
                <dd className="mt-0.5 tabular-nums text-foreground">
                  {formatDateTime(data.session?.connectedAt ?? data.session?.lastActive)}
                </dd>
              </div>
            </dl>

            {/* Tombol Kontrol Sesi */}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={!canManage || !data.health.ok || sessionMut.isPending}
                onClick={() => sessionMut.mutate({ action: "connect" })}
              >
                <PlayCircle className="mr-1.5 size-4" aria-hidden="true" />
                {sessionStatus === "ready" ? "Periksa Sesi" : "Mulai Sesi & Tampilkan QR"}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={!canManage || !data.health.ok || sessionMut.isPending || !data.session}
                onClick={() => sessionMut.mutate({ action: "stop" })}
              >
                <Square className="mr-1.5 size-4" aria-hidden="true" />
                Hentikan Sesi
              </Button>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 text-destructive hover:text-destructive"
                    disabled={
                      !canManage ||
                      !data.health.ok ||
                      sessionMut.isPending ||
                      sessionStatus !== "ready"
                    }
                  >
                    <LogOut className="mr-1.5 size-4" aria-hidden="true" />
                    Putuskan Perangkat (Logout)
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Putuskan perangkat WhatsApp?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Sesi OpenWA pada nomor{" "}
                      <strong>{data.session?.phone ? `+${data.session.phone}` : "aktif"}</strong>{" "}
                      akan logout dan seluruh pengiriman notifikasi WhatsApp otomatis berhenti
                      hingga Anda menautkan ulang lewat QR atau Pairing Code.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel autoFocus className="min-h-11" disabled={sessionMut.isPending}>
                      Batal
                    </AlertDialogCancel>
                    <AlertDialogAction
                      className="min-h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      disabled={sessionMut.isPending}
                      onClick={() => sessionMut.mutate({ action: "logout" })}
                    >
                      Ya, putuskan perangkat
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>

            {/* Form Alternatif Pairing Code 8 Digit */}
            <form
              aria-labelledby="pairing-heading"
              onSubmit={handlePairingSubmit}
              className="space-y-3 rounded-lg border border-border bg-background p-4"
            >
              <div className="flex items-center gap-2">
                <Link2 className="size-4 text-primary" aria-hidden="true" />
                <h3 id="pairing-heading" className="text-sm font-semibold text-foreground">
                  Alternatif Tautkan dengan Pairing Code 8 Digit
                </h3>
              </div>
              <p id="pairing-help" className="text-xs text-muted-foreground">
                Berguna bila Anda membuka Admin di HP yang sama. Masukkan nomor WhatsApp khusus yang
                akan dipakai sebagai pengirim.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex-1">
                  <Label htmlFor="wa-pairing-phone" className="sr-only">
                    Nomor WhatsApp Pengirim
                  </Label>
                  <Input
                    id="wa-pairing-phone"
                    name="pairingPhone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-describedby="pairing-help"
                    placeholder="Contoh: 081234567890 atau 6281234567890"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    className="min-h-11"
                    required
                  />
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={!canManage || !data.health.ok || sessionMut.isPending}
                  className="min-h-11"
                >
                  Buat Kode 8 Digit
                </Button>
              </div>
              {pairingCode ? (
                <div className="rounded-lg border border-primary/40 bg-primary/10 px-4 py-3 text-center">
                  <p className="text-xs font-medium text-muted-foreground">
                    Masukkan kode ini di WhatsApp &gt; Perangkat Tertaut &gt; Tautkan dengan Nomor Telepon
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold tracking-[0.22em] text-primary">
                    {pairingCode}
                  </p>
                </div>
              ) : null}
            </form>
          </section>

          {/* Kolom Kanan: QR Code & Panduan Anti-Ban */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-5">
            <div className="flex items-center gap-2">
              <QrCode className="size-4 text-primary" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-foreground">
                Scan QR Perangkat WhatsApp
              </h2>
            </div>

            {sessionStatus === "ready" ? (
              <div className="rounded-xl border border-success/35 bg-success/10 p-6 text-center">
                <CheckCircle2 className="mx-auto size-10 text-success" aria-hidden="true" />
                <p className="mt-2 font-display text-sm font-semibold text-foreground">
                  WhatsApp Siap Mengirim Notifikasi
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Sesi aktif pada nomor +{data.session?.phone}. Atur 11 event otomatis pada tab
                  Aturan &amp; 11 Template.
                </p>
              </div>
            ) : liveQr ? (
              <div className="flex flex-col items-center rounded-xl border border-border bg-card p-4">
                <div className="rounded-lg bg-white p-2.5">
                  <img
                    src={liveQr}
                    alt="Kode QR untuk menautkan WhatsApp OpenWA"
                    className="aspect-square w-full max-w-[248px] object-contain"
                  />
                </div>
                <p className="mt-3 text-center text-xs text-muted-foreground">
                  Buka WhatsApp di HP &gt; Menu &gt; Perangkat Tertaut &gt; Tautkan Perangkat. QR
                  diperbarui otomatis tiap 4 detik.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
                <QrCode className="mx-auto size-9 text-muted-foreground/60" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-foreground">QR belum aktif</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Klik tombol <strong>Mulai Sesi &amp; Tampilkan QR</strong> di sebelah kiri untuk
                  memunculkan kode QR baru.
                </p>
              </div>
            )}

            <div className="rounded-lg border border-warning/35 bg-warning/10 p-3.5 text-xs">
              <p className="font-semibold text-warning-foreground dark:text-warning">
                Panduan Anti-Ban OpenWA (Wajib Diperhatikan)
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                <li>
                  Gunakan <strong>nomor WhatsApp khusus</strong> (bukan nomor pribadi utama).
                </li>
                <li>
                  Setiap template memakai sintaks variasi <code>{"{opsi A|opsi B|opsi C}"}</code>{" "}
                  yang menghasilkan susunan kalimat unik di setiap nomor pesanan tanpa mengubah kode
                  voucher atau password akun.
                </li>
                <li>
                  Sistem hanya memproses transaksi baru setelah WA diaktifkan (tidak pernah mengirim
                  ke riwayat transaksi lama).
                </li>
              </ul>
            </div>
          </section>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 2: ATURAN PENGIRIMAN & 10 TEMPLATE VARIASI UNIK               */}
      {/* ================================================================= */}
      {tab === "templates" ? (
        <form
          aria-labelledby="wa-config-heading"
          onSubmit={handleSaveForm}
          className="grid gap-6 lg:grid-cols-12"
        >
          <section className="space-y-5 rounded-xl border border-border bg-card p-5 lg:col-span-7">
            <div>
                <h2 id="wa-config-heading" className="font-display text-base font-semibold text-foreground">
                Aturan Otomasi 11 Event Siklus Transaksi
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Nomor tujuan diambil dari kolom Nomor WhatsApp di Pengaturan Profil Pembeli maupun
                Seller Toko (menghormati sakelar izin WhatsApp masing-masing pengguna).
              </p>
            </div>

            <fieldset className="space-y-3 rounded-lg border border-border p-4">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Status Utama &amp; Keamanan Kredensial
              </legend>

              <label
                htmlFor="wa-enabled"
                className="flex cursor-pointer items-center justify-between gap-3 py-1"
              >
                <div>
                  <span className="block text-sm font-semibold text-foreground">
                    Aktifkan Pengiriman WhatsApp Otomatis
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Hanya memproses transaksi baru sejak fitur diaktifkan (aman dari spam order lama).
                  </span>
                </div>
                <Switch
                  id="wa-enabled"
                  checked={enabled}
                  disabled={!canManage}
                  onCheckedChange={setEnabled}
                />
              </label>

              <div className="border-t border-border/70 pt-3">
                <label
                  htmlFor="wa-creds"
                  className="flex cursor-pointer items-center justify-between gap-3 py-1"
                >
                  <div>
                    <span className="block text-sm font-medium text-foreground">
                      Sertakan Detail Kode Voucher / Akun Langsung di Pesan WA
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Jika dimatikan, WA hanya mengirim tautan aman menuju Dashboard Pesanan. Berkas
                      unduhan selalu memakai tautan resmi agar kuota &amp; proteksi refund terjaga.
                    </span>
                  </div>
                  <Switch
                    id="wa-creds"
                    checked={sendCredentialsInWa}
                    disabled={!canManage}
                    onCheckedChange={setSendCredentialsInWa}
                  />
                </label>
              </div>
            </fieldset>

            {/* Grup Event Pembeli */}
            <fieldset className="space-y-3 rounded-lg border border-border p-4">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Notifikasi untuk Pembeli ({buyerEvents.length} Event)
              </legend>
              {buyerEvents.map((ev, index) => (
                <div
                  key={ev.event}
                  className={cn(index > 0 && "border-t border-border/70 pt-3")}
                >
                  <div className="flex items-start justify-between gap-3">
                    <label
                      htmlFor={`wa-toggle-${ev.templateKey}`}
                      className="flex-1 cursor-pointer"
                    >
                      <span className="block text-sm font-medium text-foreground">
                        {index + 1}. {ev.label}
                      </span>
                      <span className="block text-xs text-muted-foreground">{ev.shortDesc}</span>
                    </label>
                    <div className="flex shrink-0 items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={activeEditorKey === ev.templateKey ? "secondary" : "ghost"}
                        onClick={() => setActiveEditorKey(ev.templateKey)}
                        className="h-7 px-2 text-[11px]"
                      >
                        Edit Template
                      </Button>
                      <Switch
                        id={`wa-toggle-${ev.templateKey}`}
                        checked={toggles[ev.templateKey]}
                        disabled={!canManage}
                        onCheckedChange={(val) => setToggle(ev.templateKey, val)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </fieldset>

            {/* Grup Event Seller Toko */}
            <fieldset className="space-y-3 rounded-lg border border-border p-4">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Notifikasi untuk Seller Toko ({sellerEvents.length} Event)
              </legend>
              {sellerEvents.map((ev, index) => (
                <div
                  key={ev.event}
                  className={cn(index > 0 && "border-t border-border/70 pt-3")}
                >
                  <div className="flex items-start justify-between gap-3">
                    <label
                      htmlFor={`wa-toggle-${ev.templateKey}`}
                      className="flex-1 cursor-pointer"
                    >
                      <span className="block text-sm font-medium text-foreground">
                        {index + 1}. {ev.label}
                      </span>
                      <span className="block text-xs text-muted-foreground">{ev.shortDesc}</span>
                    </label>
                    <div className="flex shrink-0 items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={activeEditorKey === ev.templateKey ? "secondary" : "ghost"}
                        onClick={() => setActiveEditorKey(ev.templateKey)}
                        className="h-7 px-2 text-[11px]"
                      >
                        Edit Template
                      </Button>
                      <Switch
                        id={`wa-toggle-${ev.templateKey}`}
                        checked={toggles[ev.templateKey]}
                        disabled={!canManage}
                        onCheckedChange={(val) => setToggle(ev.templateKey, val)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </fieldset>

            <div className="space-y-1.5">
              <Label htmlFor="wa-session-name">Nama Sesi OpenWA</Label>
              <Input
                id="wa-session-name"
                name="sessionName"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                pattern="^[a-zA-Z0-9-]{3,50}$"
                required
                disabled={!canManage}
                className="min-h-11 font-mono"
              />
            </div>

            {/* Editor Template Terpilih */}
            <div className="space-y-4 border-t border-border pt-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    Editor Template &amp; Variasi Kata Unik
                  </h3>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {activeMeta.event}
                  </Badge>
                </div>
                <p id="wa-template-vars-help" className="text-xs text-muted-foreground">
                  Gunakan token <code>{"{{...}}"}</code> untuk data nyata transaksi dan{" "}
                  <code>{"{pilihan 1|pilihan 2|pilihan 3}"}</code> agar susunan kalimat bervariasi
                  unik secara otomatis di setiap pesanan.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {WA_TEMPLATE_VARIABLES.map((v) => (
                    <Badge
                      key={v.token}
                      variant="secondary"
                      className="font-mono text-[10px]"
                    >
                      {v.token}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilih template event">
                {WA_EVENT_META.map((ev) => {
                  const selected = ev.templateKey === activeEditorKey;
                  return (
                    <button
                      key={ev.event}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setActiveEditorKey(ev.templateKey)}
                      className={cn(
                        "min-h-9 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted/30 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {ev.label.replace(" (Seller)", "")}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wa-active-template-editor">
                  Isi Template: {activeMeta.label} (<code>{activeMeta.event}</code>)
                </Label>
                <Textarea
                  id="wa-active-template-editor"
                  name={`template_${activeEditorKey}`}
                  aria-describedby="wa-template-vars-help"
                  rows={9}
                  value={templates[activeEditorKey]}
                  onChange={(e) => setTemplateText(activeEditorKey, e.target.value)}
                  disabled={!canManage}
                  required
                  className="font-mono text-xs leading-relaxed"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Button type="submit" disabled={!canManage || saveMut.isPending} className="min-h-11">
                {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan WhatsApp"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!canManage}
                className="min-h-11"
                onClick={() => setTemplateText(activeEditorKey, DEFAULT_WA_TEMPLATES[activeEditorKey])}
              >
                Reset Template Ini
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!canManage}
                className="min-h-11"
                onClick={() => setTemplates({ ...DEFAULT_WA_TEMPLATES })}
              >
                Reset Semua 11 Template
              </Button>
            </div>
          </section>

          {/* Pratinjau Langsung Chat WhatsApp & Simulator Variasi */}
          <aside className="space-y-4 rounded-xl border border-border bg-card p-5 lg:col-span-5 lg:sticky lg:top-20 lg:self-start">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="size-4 text-primary" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-foreground">
                  Pratinjau Pesan WhatsApp
                </h3>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPreviewVariantIdx((idx) => (idx + 1) % PREVIEW_SEEDS.length)}
              >
                <Shuffle className="mr-1.5 size-3.5" aria-hidden="true" />
                Ganti Variasi Kata
              </Button>
            </div>

            <p className="text-xs text-muted-foreground">
              Simulasi tampilan pesan <strong>{activeMeta.label}</strong> pada WhatsApp penerima.
              Klik tombol variasi di bawah untuk memeriksa keunikan kalimat antar pesanan.
            </p>

            <div
              className="grid grid-cols-4 gap-1.5"
              role="group"
              aria-label="Pilih simulasi variasi kalimat"
            >
              {PREVIEW_SEEDS.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={previewVariantIdx === idx}
                  onClick={() => setPreviewVariantIdx(idx)}
                  className={cn(
                    "min-h-9 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    previewVariantIdx === idx
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-success/25 bg-surface p-4">
              <div className="rounded-xl rounded-tl-sm border border-border bg-card p-3.5 text-xs leading-relaxed text-foreground shadow-xs whitespace-pre-wrap break-words">
                {previewRenderedMsg}
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Catatan: pada event <code>order.awaiting_payment</code>, sistem memberi jeda verifikasi
              singkat 2,8 detik agar pembeli yang langsung melunasi pesanan dengan Saldo Ebrystore
              penuh hanya menerima pesan konfirmasi lunas tanpa duplikasi tagihan.
            </p>
          </aside>
        </form>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 3: TES KIRIM & LOG PENGIRIMAN IDEMPOTEN                       */}
      {/* ================================================================= */}
      {tab === "logs" ? (
        <div className="space-y-6">
          <form
            aria-labelledby="wa-test-heading"
            onSubmit={handleTestSubmit}
            className="rounded-xl border border-border bg-card p-5"
          >
            <h2 id="wa-test-heading" className="font-display text-base font-semibold text-foreground">
              Uji Kirim Pesan WhatsApp
            </h2>
            <p id="wa-test-help" className="mt-0.5 text-xs text-muted-foreground">
              Sistem mengecek apakah nomor terdaftar di WhatsApp terlebih dahulu sebelum mengirim.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <Label htmlFor="wa-test-phone">Nomor Tujuan</Label>
                <Input
                  id="wa-test-phone"
                  name="testPhone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby="wa-test-help"
                  placeholder="081234567890"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  required
                  className="mt-1 min-h-11"
                />
              </div>
              <div className="sm:col-span-6">
                <Label htmlFor="wa-test-message">Isi Pesan Uji</Label>
                <Input
                  id="wa-test-message"
                  name="testMessage"
                  value={testMsg}
                  onChange={(e) => setTestMsg(e.target.value)}
                  required
                  className="mt-1 min-h-11"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <Button
                  type="submit"
                  disabled={!canManage || !data.health.ok || testMut.isPending}
                  className="min-h-11 w-full"
                >
                  <Send className="mr-1.5 size-4" aria-hidden="true" />
                  {testMut.isPending ? "Mengirim..." : "Kirim Tes"}
                </Button>
              </div>
            </div>
          </form>

          <section className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-foreground">
                  Riwayat Pengiriman Transaksi ke WhatsApp
                </h2>
                <p className="text-xs text-muted-foreground">
                  Nomor ter-masking dan tidak pernah menyimpan password akun atau kode lisensi dalam
                  log.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(["all", "sent", "failed", "skipped"] as const).map((f) => (
                  <Button
                    key={f}
                    type="button"
                    size="sm"
                    variant={logFilter === f ? "default" : "outline"}
                    onClick={() => setLogFilter(f)}
                  >
                    {f === "all"
                      ? "Semua"
                      : f === "sent"
                        ? "Terkirim"
                        : f === "failed"
                          ? "Gagal"
                          : "Dilewati"}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!canManage || resendMut.isPending}
                  onClick={() => resendMut.mutate({ runSweep: true })}
                >
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                  Sapuan Kirim Sekarang
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">
                  Daftar log pengiriman notifikasi WhatsApp terbaru beserta status dan aksi kirim ulang
                </caption>
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Referensi &amp; Event
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Nomor Tujuan
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Waktu
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredLogs.length === 0 ? (
                    <AdminTableEmptyRow
                      colSpan={5}
                      message="Belum ada riwayat pengiriman WhatsApp pada filter ini."
                    />
                  ) : (
                    filteredLogs.map((row) => (
                      <tr key={row.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-foreground">
                            {row.order_number ?? row.entity_id.slice(0, 8)}
                          </p>
                          <p className="text-muted-foreground">
                            {EVENT_LABELS[row.event] ?? row.event}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-foreground">
                          {row.recipient_phone_masked}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              row.status === "sent"
                                ? "default"
                                : row.status === "failed"
                                  ? "destructive"
                                  : "secondary"
                            }
                          >
                            {row.status} ({row.attempts}x)
                          </Badge>
                          {row.error ? (
                            <p className="mt-1 max-w-xs truncate font-mono text-[11px] text-muted-foreground">
                              {row.error}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-muted-foreground">
                          {formatDateTime(row.sent_at ?? row.created_at)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.status !== "sent" ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!canManage || resendMut.isPending}
                              aria-label={`Kirim Ulang ${row.order_number ?? row.entity_id.slice(0, 8)}`}
                              onClick={() => resendMut.mutate({ logId: row.id })}
                            >
                              <RotateCcw className="mr-1 size-3.5" aria-hidden="true" />
                              Kirim Ulang
                            </Button>
                          ) : (
                            <span className="font-mono text-[10px] text-muted-foreground">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 4: WA COMMERCE & CS (SESI TERPISAH, GUEST CHECKOUT & INBOX)   */}
      {/* ================================================================= */}
      {tab === "commerce" ? (
        <div role="tabpanel" aria-labelledby="wa-tab-commerce">
          {commerceQ.isLoading ? (
            <AdminLoading label="Memuat pengaturan WA Commerce..." />
          ) : commerceQ.isError || !commerceQ.data ? (
            <AdminError message="Gagal memuat konfigurasi WA Commerce." />
          ) : commerceQ.data.forbidden ? (
            <ForbiddenState permission="settings.view" />
          ) : (
            <WaCommerceTab
              canManage={canManage}
              data={commerceQ.data}
              onRefetch={() => void commerceQ.refetch()}
              isFetching={commerceQ.isFetching}
            />
          )}
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 5: AUTO-STRUK SOCIAL PROOF -> INSTAGRAM (COMPOSIO MCP)        */}
      {/* ================================================================= */}
      {tab === "social-receipt" ? (
        <div role="tabpanel" aria-labelledby="wa-tab-social-receipt">
          {commerceQ.isLoading ? (
            <AdminLoading label="Memuat pengaturan Auto-Struk Instagram..." />
          ) : commerceQ.isError || !commerceQ.data ? (
            <AdminError message="Gagal memuat pengaturan Auto-Struk Instagram." />
          ) : commerceQ.data.forbidden ? (
            <ForbiddenState permission="settings.view" />
          ) : (
            <WaSocialReceiptTab
              canManage={canManage}
              data={commerceQ.data}
              onRefetch={() => void commerceQ.refetch()}
              isFetching={commerceQ.isFetching}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
