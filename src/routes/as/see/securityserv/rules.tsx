import { useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Ban,
  Bell,
  Cloud,
  ExternalLink,
  FileCode2,
  Lock,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Unlock,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
import { SocStatusBadge, formatSocWib } from "@/components/security-soc/soc-ui";
import {
  blockSocIp,
  getSocSettingsAndBlocks,
  runSocRetentionCleanup,
  sendSocTelegramTest,
  toggleCloudflareUnderAttack,
  unblockSocIp,
  updateSocSettings,
} from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/rules")({
  component: SocRulesAndRetentionPage,
});

function SocRulesAndRetentionPage() {
  const queryClient = useQueryClient();
  const fetchSettingsFn = useServerFn(getSocSettingsAndBlocks);
  const saveSettingsFn = useServerFn(updateSocSettings);
  const blockIpFn = useServerFn(blockSocIp);
  const unblockIpFn = useServerFn(unblockSocIp);
  const toggleCfFn = useServerFn(toggleCloudflareUnderAttack);
  const sendTgTestFn = useServerFn(sendSocTelegramTest);
  const cleanupFn = useServerFn(runSocRetentionCleanup);

  const q = useQuery({
    queryKey: ["soc-settings-blocks"],
    queryFn: () => fetchSettingsFn({}),
  });

  // Form state untuk pengaturan SOC
  const [ddosRpsWarn, setDdosRpsWarn] = useState(25);
  const [ddosRpsCritical, setDdosRpsCritical] = useState(60);
  const [ddosIpBurst10s, setDdosIpBurst10s] = useState(80);
  const [honeypotEnabled, setHoneypotEnabled] = useState(true);
  const [honeypotAutoBlock, setHoneypotAutoBlock] = useState(false);
  const [freezeRegistration, setFreezeRegistration] = useState(false);
  const [hibpEnabled, setHibpEnabled] = useState(true);
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgMinSeverity, setTgMinSeverity] = useState<"MEDIUM" | "HIGH" | "CRITICAL">("HIGH");
  const [tgChatId, setTgChatId] = useState("");
  const [secContact, setSecContact] = useState("mailto:security@ebrystore.my.id");
  const [secPolicyUrl, setSecPolicyUrl] = useState("https://app.ebrystore.my.id/kebijakan-privasi");
  const [secLangs, setSecLangs] = useState("id, en");
  const [secCanonical, setSecCanonical] = useState("https://app.ebrystore.my.id/.well-known/security.txt");
  const [secExpiresDays, setSecExpiresDays] = useState(180);

  // Form tambah IP Blocklist manual
  const [newBlockIp, setNewBlockIp] = useState("");
  const [newBlockReason, setNewBlockReason] = useState("");
  const [newBlockHours, setNewBlockHours] = useState(24);
  const [newBlockSyncCf, setNewBlockSyncCf] = useState(false);

  // Retensi
  const [retentionDays, setRetentionDays] = useState(90);

  const loaded = q.data && !q.data.forbidden ? q.data : null;

  useEffect(() => {
    if (!loaded) return;
    const s = loaded.settings;
    setDdosRpsWarn(s.ddos_rps_warn);
    setDdosRpsCritical(s.ddos_rps_critical);
    setDdosIpBurst10s(s.ddos_ip_burst_10s);
    setHoneypotEnabled(s.honeypot_enabled);
    setHoneypotAutoBlock(s.honeypot_auto_block);
    setFreezeRegistration(s.freeze_registration);
    setHibpEnabled(s.hibp_password_check_enabled);
    setTgEnabled(s.telegram_alerts_enabled);
    setTgMinSeverity(s.telegram_min_severity);
    setTgChatId(s.telegram_chat_id);
    setSecContact(s.security_txt_contact);
    setSecPolicyUrl(s.security_txt_policy_url);
    setSecLangs(s.security_txt_preferred_languages);
    setSecCanonical(s.security_txt_canonical);
    setNewBlockSyncCf(loaded.envStatus.cloudflareApiReady);
  }, [loaded]);

  const saveMut = useMutation({
    mutationFn: () =>
      saveSettingsFn({
        data: {
          ddos_rps_warn: ddosRpsWarn,
          ddos_rps_critical: ddosRpsCritical,
          ddos_ip_burst_10s: ddosIpBurst10s,
          honeypot_enabled: honeypotEnabled,
          honeypot_auto_block: honeypotAutoBlock,
          freeze_registration: freezeRegistration,
          hibp_password_check_enabled: hibpEnabled,
          telegram_alerts_enabled: tgEnabled,
          telegram_min_severity: tgMinSeverity,
          telegram_chat_id: tgChatId.trim(),
          security_txt_contact: secContact.trim(),
          security_txt_policy_url: secPolicyUrl.trim(),
          security_txt_preferred_languages: secLangs.trim(),
          security_txt_canonical: secCanonical.trim(),
          security_txt_expires_days: secExpiresDays,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success("Pengaturan SOC & Paket Proteksi berhasil disimpan.");
      void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
      void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
    },
    onError: () => toast.error("Pastikan seluruh format input valid (URL, angka, Chat ID)."),
  });

  const blockMut = useMutation({
    mutationFn: () =>
      blockIpFn({
        data: {
          ip: newBlockIp.trim(),
          reason: newBlockReason.trim() || "Diblokir manual melalui SOC Rules",
          durationHours: newBlockHours,
          syncCloudflare: newBlockSyncCf,
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setNewBlockIp("");
      setNewBlockReason("");
      toast.success(`IP ${r.ip} aktif diblokir.${r.note}`);
      void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
      void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
    },
  });

  const unblockMut = useMutation({
    mutationFn: (id: string) => unblockIpFn({ data: { id } }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Blokir IP ${r.ip} dicabut.`);
      void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
      void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
    },
  });

  const cfMut = useMutation({
    mutationFn: (level: "medium" | "high" | "under_attack") => toggleCfFn({ data: { level } }),
    onSuccess: (r) => {
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(`Cloudflare security_level diubah ke "${r.level}".`);
      void queryClient.invalidateQueries({ queryKey: ["soc-settings-blocks"] });
      void queryClient.invalidateQueries({ queryKey: ["soc-live-radar"] });
    },
  });

  const tgTestMut = useMutation({
    mutationFn: () => sendTgTestFn({ data: { chatId: tgChatId.trim() || undefined } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else toast.success("Pesan tes alert berhasil dikirim ke Telegram.");
    },
  });

  const cleanMut = useMutation({
    mutationFn: () => cleanupFn({ data: { retentionDays } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else toast.success(`Retensi selesai: ${r.deletedCount} event lama dibersihkan.`);
    },
  });

  if (q.isPending) return <AdminLoading label="Memuat aturan deteksi & kontrol keamanan..." />;
  if (!loaded) return null;

  const { envStatus, blocks, cloudflare } = loaded;
  const activeBlocks = blocks.filter((b) => b.is_active);

  return (
    <div className="space-y-6">
      {/* 1. Status Kesiapan Secret & Integrasi Server (tanpa pernah menampilkan nilai secret) */}
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          Status Integrasi Proteksi (Server Environment)
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Kredensial &amp; API key hanya disimpan di environment server VPS (<code>/srv/ebrystore/app/.env</code>) dan tidak pernah disimpan di database atau dikirim ke browser.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-background p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Cloudflare Turnstile</span>
              <SocStatusBadge
                label={envStatus.turnstileEnforced ? "Aktif" : "Menunggu Secret"}
                tone={envStatus.turnstileEnforced ? "primary" : "warning"}
              />
            </div>
            <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
              Sitekey: {envStatus.turnstileSiteKey}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Env wajib: <code>TURNSTILE_SECRET</code>
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Cloudflare Edge API</span>
              <SocStatusBadge
                label={envStatus.cloudflareApiReady ? "Terhubung" : "Opsional"}
                tone={envStatus.cloudflareApiReady ? "primary" : "neutral"}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Zone: <code>{cloudflare.zoneName}</code> · Level: <strong>{cloudflare.securityLevel}</strong>
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Env: <code>CLOUDFLARE_API_TOKEN</code>
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Telegram Bot Alert</span>
              <SocStatusBadge
                label={envStatus.telegramBotTokenReady ? "Token Siap" : "Menunggu Token"}
                tone={envStatus.telegramBotTokenReady ? "primary" : "neutral"}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Chat ID: {envStatus.telegramChatIdResolved ? "Tersedia" : "Belum diisi"}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Env: <code>SECURITY_TELEGRAM_BOT_TOKEN</code>
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">HIBP &amp; security.txt</span>
              <SocStatusBadge label="Gratis & Siap" tone="primary" />
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Cek kebocoran sandi k-Anonymity (tanpa API key) + RFC 9116.
            </p>
            <a
              href="/.well-known/security.txt"
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
            >
              Buka security.txt <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* 2. Emergency Lockdown, Ambang DDoS & Honeypot + Cloudflare Level */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <Lock className="size-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-foreground">
              Emergency Lockdown, DDoS Threshold &amp; Honeypot
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Perubahan berlaku segera di seluruh worker origin dan dicatat ke <code>audit_logs</code>.
          </p>

          <div className="mt-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
              <div>
                <p className="text-xs font-semibold text-foreground">Bekukan Pendaftaran Akun Baru</p>
                <p className="text-[11px] text-muted-foreground">
                  Menolak seluruh registrasi baru di <code>/auth</code> langsung dari server saat serangan bot/spam.
                </p>
              </div>
              <Switch
                checked={freezeRegistration}
                onCheckedChange={setFreezeRegistration}
                aria-label="Bekukan pendaftaran akun baru"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
              <div>
                <p className="text-xs font-semibold text-foreground">Honeypot Scanner Trap</p>
                <p className="text-[11px] text-muted-foreground">
                  Menangkap probe <code>/.env</code>, <code>/wp-login.php</code>, <code>/phpmyadmin</code>, <code>/.git/config</code> ke Radar Live.
                </p>
              </div>
              <Switch
                checked={honeypotEnabled}
                onCheckedChange={setHoneypotEnabled}
                aria-label="Aktifkan Honeypot Scanner Trap"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
              <div>
                <p className="text-xs font-semibold text-foreground">Auto-Block IP Honeypot (24 Jam)</p>
                <p className="text-[11px] text-muted-foreground">
                  Otomatis blokir IP selama 24 jam jika menyentuh jebakan Honeypot &gt;= 3x dalam 10 detik.
                </p>
              </div>
              <Switch
                checked={honeypotAutoBlock}
                onCheckedChange={setHoneypotAutoBlock}
                aria-label="Aktifkan Auto-Block IP Honeypot"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
              <div>
                <p className="text-xs font-semibold text-foreground">HIBP Pwned Password Guard</p>
                <p className="text-[11px] text-muted-foreground">
                  Tolak sandi yang terbukti bocor di database publik saat daftar akun atau ganti kata sandi.
                </p>
              </div>
              <Switch
                checked={hibpEnabled}
                onCheckedChange={setHibpEnabled}
                aria-label="Aktifkan HIBP Password Guard"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <Label htmlFor="soc-rps-warn" className="text-[11px]">RPS Waspada</Label>
                <Input
                  id="soc-rps-warn"
                  type="number"
                  min={5}
                  max={5000}
                  value={ddosRpsWarn}
                  onChange={(e) => setDdosRpsWarn(Number(e.target.value) || 25)}
                  className="mt-1 tabular-nums"
                />
              </div>
              <div>
                <Label htmlFor="soc-rps-crit" className="text-[11px]">RPS Kritis</Label>
                <Input
                  id="soc-rps-crit"
                  type="number"
                  min={10}
                  max={20000}
                  value={ddosRpsCritical}
                  onChange={(e) => setDdosRpsCritical(Number(e.target.value) || 60)}
                  className="mt-1 tabular-nums"
                />
              </div>
              <div>
                <Label htmlFor="soc-ip-burst" className="text-[11px]">Burst IP / 10d</Label>
                <Input
                  id="soc-ip-burst"
                  type="number"
                  min={10}
                  max={5000}
                  value={ddosIpBurst10s}
                  onChange={(e) => setDdosIpBurst10s(Number(e.target.value) || 80)}
                  className="mt-1 tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Cloud className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="text-[11px] text-muted-foreground">Cloudflare Level:</span>
              {(["medium", "high", "under_attack"] as const).map((lvl) => (
                <Button
                  key={lvl}
                  type="button"
                  size="sm"
                  variant={cloudflare.securityLevel === lvl ? "default" : "outline"}
                  disabled={!envStatus.cloudflareApiReady || cfMut.isPending}
                  onClick={() => cfMut.mutate(lvl)}
                  className="h-7 px-2 text-[11px]"
                >
                  {lvl === "under_attack" ? "Under Attack" : lvl}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              disabled={saveMut.isPending}
              onClick={() => saveMut.mutate()}
            >
              <Save className="mr-1.5 size-3.5" aria-hidden="true" />
              {saveMut.isPending ? "Menyimpan..." : "Simpan Pengaturan"}
            </Button>
          </div>
        </section>

        {/* 3. Telegram Security Alert */}
        <section className="rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2">
            <Bell className="size-4 text-primary" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-foreground">
              Notifikasi Insiden Telegram Real-Time
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Kirim peringatan instan ke grup/chat admin saat terdeteksi lonjakan DDoS atau serangan Honeypot (dengan cooldown 30 detik agar tidak spam).
          </p>

          <div className="mt-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3.5 py-2.5">
              <div>
                <p className="text-xs font-semibold text-foreground">Aktifkan Alert Telegram</p>
                <p className="text-[11px] text-muted-foreground">
                  Membutuhkan <code>SECURITY_TELEGRAM_BOT_TOKEN</code> di env VPS.
                </p>
              </div>
              <Switch
                checked={tgEnabled}
                onCheckedChange={setTgEnabled}
                aria-label="Aktifkan alert Telegram"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="soc-tg-chat" className="text-xs">Telegram Chat ID</Label>
                <Input
                  id="soc-tg-chat"
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="Contoh: -1001234567890 atau 612345678"
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor="soc-tg-sev" className="text-xs">Severity Minimal</Label>
                <select
                  id="soc-tg-sev"
                  value={tgMinSeverity}
                  onChange={(e) =>
                    setTgMinSeverity(e.target.value as "MEDIUM" | "HIGH" | "CRITICAL")
                  }
                  className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="CRITICAL">CRITICAL saja (DDoS / Darurat)</option>
                  <option value="HIGH">HIGH &amp; CRITICAL (DDoS + Honeypot)</option>
                  <option value="MEDIUM">MEDIUM ke atas</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                disabled={saveMut.isPending}
                onClick={() => saveMut.mutate()}
              >
                <Save className="mr-1.5 size-3.5" aria-hidden="true" />
                Simpan Konfigurasi Telegram
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={tgTestMut.isPending}
                onClick={() => tgTestMut.mutate()}
              >
                <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                {tgTestMut.isPending ? "Mengirim..." : "Kirim Tes Alert"}
              </Button>
            </div>
          </div>

          {/* RFC 9116 security.txt Editor */}
          <div className="mt-6 border-t border-border pt-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCode2 className="size-4 text-primary" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-foreground">
                  RFC 9116 Bug Bounty / VDP (`/.well-known/security.txt`)
                </h3>
              </div>
              <a
                href="/.well-known/security.txt"
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-primary hover:underline"
              >
                Uji Live
              </a>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="sec-contact" className="text-[11px]">Contact</Label>
                <Input
                  id="sec-contact"
                  value={secContact}
                  onChange={(e) => setSecContact(e.target.value)}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor="sec-policy" className="text-[11px]">Policy URL</Label>
                <Input
                  id="sec-policy"
                  value={secPolicyUrl}
                  onChange={(e) => setSecPolicyUrl(e.target.value)}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor="sec-langs" className="text-[11px]">Preferred-Languages</Label>
                <Input
                  id="sec-langs"
                  value={secLangs}
                  onChange={(e) => setSecLangs(e.target.value)}
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor="sec-exp" className="text-[11px]">Masa Berlaku (Hari)</Label>
                <Input
                  id="sec-exp"
                  type="number"
                  min={30}
                  max={365}
                  value={secExpiresDays}
                  onChange={(e) => setSecExpiresDays(Number(e.target.value) || 180)}
                  className="mt-1 tabular-nums text-xs"
                />
              </div>
            </div>
            <div className="mt-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saveMut.isPending}
                onClick={() => saveMut.mutate()}
              >
                <Save className="mr-1.5 size-3.5" aria-hidden="true" />
                Perbarui security.txt
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* 4. Daftar Blokir IP Instan (Origin + Cloudflare Edge) */}
      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-destructive" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-foreground">
              Daftar Blokir IP Aktif ({activeBlocks.length})
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">
            IP diblokir langsung di front door <code>src/server.ts</code> (403 O(1) tanpa beban DB) dan opsional disinkronkan ke Cloudflare IP Access Rules.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newBlockIp.trim()) {
              toast.error("Masukkan alamat IPv4/IPv6 yang ingin diblokir.");
              return;
            }
            blockMut.mutate();
          }}
          className="mt-4 grid gap-3 rounded-lg border border-border bg-background p-3.5 sm:grid-cols-12"
        >
          <div className="sm:col-span-3">
            <Label htmlFor="block-ip" className="text-[11px]">Alamat IP</Label>
            <Input
              id="block-ip"
              value={newBlockIp}
              onChange={(e) => setNewBlockIp(e.target.value)}
              placeholder="Contoh: 203.0.113.45"
              className="mt-1 font-mono text-xs"
            />
          </div>
          <div className="sm:col-span-4">
            <Label htmlFor="block-reason" className="text-[11px]">Alasan</Label>
            <Input
              id="block-reason"
              value={newBlockReason}
              onChange={(e) => setNewBlockReason(e.target.value)}
              placeholder="Brute force / DDoS burst / scanner"
              className="mt-1 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="block-duration" className="text-[11px]">Durasi</Label>
            <select
              id="block-duration"
              value={newBlockHours}
              onChange={(e) => setNewBlockHours(Number(e.target.value))}
              className="mt-1 flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value={1}>1 Jam</option>
              <option value={24}>24 Jam</option>
              <option value={168}>7 Hari</option>
              <option value={0}>Permanen</option>
            </select>
          </div>
          <div className="flex items-end sm:col-span-3">
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={blockMut.isPending}
              className="h-9 w-full text-xs"
            >
              <Ban className="mr-1.5 size-3.5" aria-hidden="true" />
              {blockMut.isPending ? "Memblokir..." : "Blokir IP Sekarang"}
            </Button>
          </div>
          {envStatus.cloudflareApiReady ? (
            <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-12">
              <input
                type="checkbox"
                checked={newBlockSyncCf}
                onChange={(e) => setNewBlockSyncCf(e.target.checked)}
                className="size-4 rounded border-border accent-[var(--primary)]"
              />
              Sinkronkan blokir ke Cloudflare Edge IP Access Rules (blokir sebelum menyentuh VPS)
            </label>
          ) : null}
        </form>

        <div className="mt-4 overflow-x-auto">
          {activeBlocks.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada IP yang diblokir aktif saat ini.</p>
          ) : (
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">IP Address</th>
                  <th className="px-3 py-2 font-medium">Alasan &amp; Sumber</th>
                  <th className="px-3 py-2 font-medium">Cloudflare</th>
                  <th className="px-3 py-2 font-medium">Berakhir (WIB)</th>
                  <th className="px-3 py-2 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {activeBlocks.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-mono font-semibold text-foreground">{b.ip_address}</td>
                    <td className="px-3 py-2">
                      <p className="text-foreground">{b.reason}</p>
                      <p className="text-[11px] text-muted-foreground">{b.source}</p>
                    </td>
                    <td className="px-3 py-2">
                      <SocStatusBadge
                        label={b.cloudflare_rule_id ? "Synced Edge" : "Origin Only"}
                        tone={b.cloudflare_rule_id ? "primary" : "neutral"}
                      />
                    </td>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">
                      {b.expires_at ? formatSocWib(b.expires_at) : "Permanen"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={unblockMut.isPending}
                        onClick={() => unblockMut.mutate(b.id)}
                        className="h-8 text-[11px]"
                      >
                        <Unlock className="mr-1 size-3" aria-hidden="true" />
                        Cabut Blokir
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* 5. Retensi & Pintasan Terkait */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">
            Retensi &amp; Pembersihan `security_events`
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Jalankan RPC `cleanup_old_security_events` agar tabel pemantauan tetap ringan dan patuh kebijakan retensi. Memerlukan izin `security.settings.manage`.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="soc-retention-days" className="text-xs font-medium text-foreground">
                Simpan data (hari)
              </label>
              <Input
                id="soc-retention-days"
                type="number"
                min={30}
                max={365}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value) || 90)}
                className="mt-1 w-32 tabular-nums"
              />
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="outline" disabled={cleanMut.isPending}>
                  <Trash2 className="mr-1.5 size-4" aria-hidden="true" />
                  Bersihkan Event Lama
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Bersihkan security_events lebih tua dari {retentionDays} hari?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Event keamanan yang sudah selesai dan melewati batas {retentionDays} hari akan dihapus dari tabel utama dan aksi ini dicatat di audit_logs.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Batal</AlertDialogCancel>
                  <AlertDialogAction onClick={() => cleanMut.mutate()}>
                    Jalankan Pembersihan
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5">
          <h2 className="font-display text-base font-semibold text-foreground">
            Integrasi Panel Keamanan Terkait
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Pintasan cepat ke pengelola kebijakan terkait pada portal Admin dan Social Admin.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link to="/admin/settings/security">Security Center Lama (/admin)</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/see/as/socialadmin/pengaturan">Guardrail &amp; Kill-Switch Teras</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to="/admin/izin">Matriks RBAC Admin</Link>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
