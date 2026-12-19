import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Mail,
  Monitor,
  Save,
  Send,
  Server,
  Smartphone,
  Trash2,
} from "@/components/icons/lucide-compat";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  clearSmtpConfig,
  getEmailStatus,
  previewEmailTemplate,
  saveSmtpConfig,
  sendTestEmail,
} from "@/lib/email-admin.functions";
import {
  EMAIL_TEMPLATE_PREVIEW_OPTIONS,
  type EmailPreviewTemplateKey,
} from "@/lib/email-templates";
import { cn } from "@/lib/utils";

const PROVIDER_PRESET = [
  { label: "SumoPod SSL (465)", host: "smtp.sumopod.com", port: 465, secure: true },
  { label: "SumoPod (587)", host: "smtp.sumopod.com", port: 587, secure: false },
  { label: "Gmail / Google Workspace", host: "smtp.gmail.com", port: 587, secure: false },
  { label: "Brevo", host: "smtp-relay.brevo.com", port: 587, secure: false },
  { label: "Resend", host: "smtp.resend.com", port: 465, secure: true },
];

export function EmailHealthPanel() {
  const qc = useQueryClient();
  const fetchStatus = useServerFn(getEmailStatus);
  const fetchPreview = useServerFn(previewEmailTemplate);
  const sendTest = useServerFn(sendTestEmail);
  const saveConfig = useServerFn(saveSmtpConfig);
  const clearConfig = useServerFn(clearSmtpConfig);

  const [testRecipient, setTestRecipient] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState<EmailPreviewTemplateKey>("order-paid");
  const [previewOpen, setPreviewOpen] = useState(true);
  const [previewMode, setPreviewMode] = useState<"html" | "text">("html");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [form, setForm] = useState({
    host: "smtp.sumopod.com",
    port: 465,
    secure: true,
    user: "",
    password: "",
    from: "noreply@email.ebrystore.my.id",
    replyTo: "",
  });
  const [formOpen, setFormOpen] = useState(false);

  const { data, isPending, refetch } = useQuery({
    queryKey: ["email-status"],
    queryFn: () => fetchStatus({}),
    staleTime: 15_000,
  });

  const previewQ = useQuery({
    queryKey: ["email-template-preview", selectedTemplate],
    queryFn: () => fetchPreview({ data: { template: selectedTemplate } }),
    enabled: previewOpen,
    staleTime: 60_000,
  });

  const status = data as any;
  useEffect(() => {
    if (!status || status.forbidden) return;
    setForm((prev) => ({
      ...prev,
      host: status.host ?? prev.host,
      port: status.port ?? prev.port,
      secure: typeof status.secure === "boolean" ? status.secure : prev.secure,
      user: status.user ?? "",
      from: status.from || prev.from,
      replyTo: status.replyTo ?? "",
    }));
  }, [status]);

  const testMutation = useMutation({
    mutationFn: () =>
      sendTest({
        data: {
          recipient: testRecipient.trim() || undefined,
          template: selectedTemplate,
        },
      }),
    onSuccess: (res: any) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Email uji gagal dikirim.");
        return;
      }
      toast.success(`Email uji terkirim ke ${res.recipient}.`);
      void refetch();
    },
    onError: () => toast.error("Email uji gagal dikirim."),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      saveConfig({
        data: {
          host: form.host.trim(),
          port: Number(form.port),
          secure: form.secure,
          user: form.user.trim(),
          password: form.password || undefined,
          from: form.from.trim(),
          replyTo: form.replyTo.trim() || undefined,
        },
      }),
    onSuccess: async (res: any) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Konfigurasi gagal disimpan.");
        return;
      }
      toast.success("Konfigurasi SMTP tersimpan.");
      setForm((prev) => ({ ...prev, password: "" }));
      await qc.invalidateQueries({ queryKey: ["email-status"] });
      void refetch();
    },
    onError: () => toast.error("Konfigurasi gagal disimpan."),
  });

  const clearMutation = useMutation({
    mutationFn: () => clearConfig({}),
    onSuccess: async (res: any) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Gagal menghapus konfigurasi.");
        return;
      }
      toast.success("Konfigurasi SMTP dihapus. Sistem kembali memakai kredensial server.");
      setForm((prev) => ({ ...prev, password: "" }));
      await qc.invalidateQueries({ queryKey: ["email-status"] });
      void refetch();
    },
    onError: () => toast.error("Gagal menghapus konfigurasi SMTP."),
  });

  if (isPending) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        Memeriksa status email...
      </div>
    );
  }
  if (!status || status?.forbidden) return null;

  const lastFailure = (status.recent ?? []).find((r: any) => r.status === "failed");

  return (
    <section
      aria-labelledby="email-health-heading"
      className="space-y-4 rounded-xl border border-border bg-card p-4"
    >
      {/* Status */}
      <div className="flex items-start gap-3">
        <span
          className={`grid size-10 shrink-0 place-items-center rounded-xl ${
            status.ready
              ? "bg-success/10 text-success"
              : "bg-warning/15 text-warning-foreground dark:text-warning"
          }`}
        >
          <Mail className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id="email-health-heading" className="text-sm font-bold text-foreground">
            Status pengiriman email SMTP
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {status.ready
              ? `Aktif lewat ${status.host} port ${status.port} (${status.secure ? "SSL/TLS" : "STARTTLS/Polos"})${
                  status.source === "database" ? " dari pengaturan admin" : " dari environment server"
                }. Pengirim: ${status.from || "-"}.`
              : "SMTP belum dikonfigurasi. Isi kredensial SumoPod SMTP di bawah untuk mengaktifkan email."}
          </p>
        </div>
      </div>

      {/* Ringkasan pengiriman */}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Terkirim", value: status.summary?.sent ?? 0, tone: "text-success" },
          { label: "Gagal", value: status.summary?.failed ?? 0, tone: "text-destructive" },
          { label: "Dilewati", value: status.summary?.skipped ?? 0, tone: "text-muted-foreground" },
          {
            label: "Menunggu",
            value: status.summary?.pending ?? 0,
            tone: "text-warning-foreground dark:text-warning",
          },
        ].map((item) => (
          <div key={item.label} className="rounded-lg border border-border bg-surface p-3">
            <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
            <dd className={`mt-1 text-lg font-bold tabular-nums ${item.tone}`}>{item.value}</dd>
          </div>
        ))}
      </dl>

      {lastFailure ? (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0 text-xs">
            <p className="font-semibold text-foreground">Kegagalan terakhir</p>
            <p className="mt-0.5 break-words text-muted-foreground">
              {lastFailure.template}: {lastFailure.error ?? "tanpa pesan"}
            </p>
          </div>
        </div>
      ) : null}

      {/* Pratinjau & Uji Template Email Modern */}
      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Label htmlFor="email-template-select" className="text-xs font-semibold">
              Template email transaksional &amp; uji kirim
            </Label>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              Pilih jenis email transaksi untuk pratinjau langsung atau kirim uji ke kotak masuk Anda.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            onClick={() => setPreviewOpen((v) => !v)}
            aria-expanded={previewOpen}
          >
            <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
            {previewOpen ? "Sembunyikan pratinjau" : "Lihat pratinjau"}
          </Button>
        </div>

        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <select
            id="email-template-select"
            value={selectedTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value as EmailPreviewTemplateKey)}
            className="min-h-11 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {EMAIL_TEMPLATE_PREVIEW_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                [{opt.category}] {opt.label}
              </option>
            ))}
          </select>

          <Input
            id="email-test-recipient"
            type="email"
            aria-label="Email tujuan uji"
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
            placeholder="Email tujuan (kosong = akun Anda)"
            className="min-h-11 min-w-0"
          />

          <Button
            type="button"
            className="min-h-11"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate()}
          >
            {testMutation.isPending ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="mr-1.5 size-4" aria-hidden="true" />
            )}
            {testMutation.isPending ? "Mengirim..." : "Kirim uji"}
          </Button>
        </div>

        {previewOpen ? (
          <div className="space-y-2.5 rounded-xl border border-border bg-surface/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-xs">
                <span className="font-medium text-muted-foreground">Subjek: </span>
                <span className="font-semibold text-foreground">
                  {previewQ.data?.ok ? previewQ.data.subject : "Memuat..."}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewMode("html")}
                  className={cn(
                    "min-h-8 rounded-lg px-2.5 text-xs font-medium",
                    previewMode === "html"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  HTML
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("text")}
                  className={cn(
                    "min-h-8 rounded-lg px-2.5 text-xs font-medium",
                    previewMode === "text"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  Teks
                </button>
                {previewMode === "html" ? (
                  <>
                    <button
                      type="button"
                      aria-label="Lebar desktop"
                      onClick={() => setPreviewDevice("desktop")}
                      className={cn(
                        "grid size-8 place-items-center rounded-lg",
                        previewDevice === "desktop"
                          ? "bg-primary/12 text-primary"
                          : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      <Monitor className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Lebar mobile"
                      onClick={() => setPreviewDevice("mobile")}
                      className={cn(
                        "grid size-8 place-items-center rounded-lg",
                        previewDevice === "mobile"
                          ? "bg-primary/12 text-primary"
                          : "text-muted-foreground hover:bg-muted",
                      )}
                    >
                      <Smartphone className="size-3.5" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {previewQ.isPending ? (
              <div className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
                Memuat pratinjau template...
              </div>
            ) : previewQ.data?.ok ? (
              previewMode === "html" ? (
                <div className="flex justify-center overflow-x-auto rounded-lg bg-[#0D1011] p-2.5">
                  <iframe
                    title="Pratinjau template email Ebrystore"
                    sandbox=""
                    srcDoc={previewQ.data.html}
                    className={cn(
                      "h-[680px] w-full rounded-md border border-white/10 bg-[#141819] transition-all",
                      previewDevice === "mobile" ? "max-w-[375px]" : "max-w-[640px]",
                    )}
                  />
                </div>
              ) : (
                <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3.5 font-mono text-xs leading-relaxed text-foreground">
                  {previewQ.data.text}
                </pre>
              )
            ) : (
              <p className="text-xs text-destructive">Pratinjau gagal dimuat.</p>
            )}
          </div>
        ) : null}
      </div>

      {/* Konfigurasi SMTP */}
      <div className="border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-xs font-semibold text-foreground">Konfigurasi SMTP</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-10"
            onClick={() => setFormOpen((v) => !v)}
            aria-expanded={formOpen}
            aria-controls="smtp-form"
          >
            {formOpen ? "Tutup" : "Ubah konfigurasi"}
          </Button>
        </div>

        {formOpen ? (
          <div id="smtp-form" className="mt-3 space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Provider umum</Label>
              <div className="flex flex-wrap gap-2">
                {PROVIDER_PRESET.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        host: preset.host,
                        port: preset.port,
                        secure: preset.secure,
                      }))
                    }
                    className="min-h-10 rounded-lg border border-border bg-surface px-3 text-xs font-medium transition-colors hover:border-accent/50 hover:bg-surface-selected focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Memilih provider mengisi host, port, dan mode SSL secara otomatis. Kredensial tetap milik akun Anda.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="smtp-host">Host</Label>
                <Input
                  id="smtp-host"
                  value={form.host}
                  onChange={(e) => setForm({ ...form, host: e.target.value })}
                  placeholder="smtp.sumopod.com"
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="smtp-port">Port</Label>
                <Input
                  id="smtp-port"
                  type="number"
                  value={form.port}
                  onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                  className="min-h-11 tabular-nums"
                />
              </div>
            </div>

            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-surface px-3">
              <Switch
                checked={form.secure}
                onCheckedChange={(v) => setForm({ ...form, secure: v })}
                aria-label="TLS langsung"
              />
              <span className="text-xs">
                <span className="block font-medium text-foreground">SSL / TLS langsung (port 465)</span>
                <span className="text-muted-foreground">
                  Aktifkan untuk port 465 (SumoPod SSL). Matikan bila memakai port 587.
                </span>
              </span>
            </label>

            <div className="space-y-1.5">
              <Label htmlFor="smtp-user">Username</Label>
              <Input
                id="smtp-user"
                value={form.user}
                onChange={(e) => setForm({ ...form, user: e.target.value })}
                autoComplete="off"
                className="min-h-11"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="smtp-password">Password</Label>
              <Input
                id="smtp-password"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Kosongkan untuk mempertahankan yang tersimpan"
                autoComplete="new-password"
                className="min-h-11"
              />
              <p className="text-xs text-muted-foreground">
                Disimpan terenkripsi AES-256-GCM di database. Tidak pernah ditampilkan kembali setelah disimpan.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="smtp-from">Email pengirim</Label>
                <Input
                  id="smtp-from"
                  type="email"
                  value={form.from}
                  onChange={(e) => setForm({ ...form, from: e.target.value })}
                  placeholder="noreply@email.ebrystore.my.id"
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="smtp-reply">Reply-to (opsional)</Label>
                <Input
                  id="smtp-reply"
                  type="email"
                  value={form.replyTo}
                  onChange={(e) => setForm({ ...form, replyTo: e.target.value })}
                  placeholder="Kosongkan bila sama dengan pengirim"
                  className="min-h-11"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="min-h-11"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="mr-1.5 size-4" aria-hidden="true" />
                )}
                {saveMutation.isPending ? "Menyimpan..." : "Simpan konfigurasi"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={clearMutation.isPending}
                onClick={() => clearMutation.mutate()}
              >
                <Trash2 className="mr-1.5 size-4" aria-hidden="true" />
                Hapus, pakai kredensial server
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Menghapus konfigurasi tidak mematikan email bila server masih punya kredensial di
              environment.
            </p>
          </div>
        ) : null}
      </div>

      {/* Riwayat singkat */}
      {status.recent?.length ? (
        <div className="border-t border-border pt-3">
          <p className="mb-2 text-xs font-semibold text-foreground">10 pengiriman terakhir</p>
          <ul className="space-y-1.5">
            {status.recent.slice(0, 6).map((row: any, index: number) => (
              <li key={index} className="flex items-center gap-2 text-xs">
                {row.status === "sent" ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-success" aria-hidden="true" />
                ) : (
                  <AlertTriangle
                    className="size-3.5 shrink-0 text-warning-foreground dark:text-warning"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {row.template}
                  {row.error ? `: ${row.error}` : ""}
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {new Date(row.created_at).toLocaleString("id-ID", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
