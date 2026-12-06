import { useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BellRing,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  KeyRound,
  LifeBuoy,
  Lock,
  LogOut,
  Mail,
  MessageSquarePlus,
  MessagesSquare,
  Phone,
  Pencil,
  ReceiptText,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { AuthorAvatar } from "@/components/threads/thread-card";
import { ThreadsOnlineSetting } from "@/components/threads/threads-online";
import { ThreadsProfileEditor } from "@/components/threads/threads-profile-editor";
import { WebPushSettingsItem } from "@/components/ebry/web-push-panel";
import { CardSkeleton, ErrorState } from "@/components/ebry/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useSession } from "@/hooks/use-session";
import { supabase } from "@/integrations/supabase/client";
import { formatRupiah } from "@/lib/format";
import { adminPortalSignOut, changeMyPassword } from "@/lib/admin-auth.functions";
import {
  getCustomerSummary,
  getMyCredit,
  getMyProfile,
  updateMyProfile,
} from "@/lib/orders.functions";
import { getPublicCreatorProfile, getSocialBootstrap } from "@/lib/social-threads.functions";
import {
  clearUserBrowserStorage,
  cn,
  isRenderableImageUrl,
  toSafeUiErrorMessage,
} from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard/pengaturan")({
  head: () => ({
    meta: [
      { title: "Pengaturan Teras | Ebrystore" },
      {
        name: "description",
        content: "Kelola nama, nomor telepon, dan keamanan akun Ebrystore Anda.",
      },
      { property: "og:title", content: "Pengaturan Teras | Ebrystore" },
      { property: "og:description", content: "Perbarui data profil dan kata sandi akun Anda." },
      { property: "og:type", content: "website" },
      { property: "twitter:card", content: "summary" },
      { property: "robots", content: "noindex" },
    ],
  }),
  component: ProfilSaya,
});

type EditTarget = "name" | "phone" | "password" | null;

/** Ikon monokrom tipis di kiri baris pengaturan tanpa kotak warna berulang. */
function IconTile({
  icon: Icon,
  tone = "accent",
}: {
  icon: LucideIcon;
  tone?: "accent" | "danger";
}) {
  return (
    <span
      className={cn(
        "grid size-5 shrink-0 place-items-center",
        tone === "danger" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <Icon className="size-[18px]" aria-hidden="true" />
    </span>
  );
}

const ROW =
  "flex min-h-14 w-full items-center gap-3.5 py-3.5 text-left transition-colors hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-2";

/** Baris info: label abu kecil di atas, nilai di bawah. */
function InfoRow({
  icon,
  label,
  value,
  placeholder,
  onEdit,
  trailing,
}: {
  icon: LucideIcon;
  label: string;
  value: string | null | undefined;
  placeholder?: string;
  onEdit?: () => void;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      <IconTile icon={icon} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span
          className={cn(
            "block truncate text-sm font-semibold",
            value ? "text-foreground" : "font-normal text-muted-foreground",
          )}
        >
          {value || placeholder || "-"}
        </span>
      </span>
      {trailing ??
        (onEdit ? (
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : null)}
    </>
  );
  return (
    <li className="border-b border-border/80 last:border-b-0">
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className={ROW}
          aria-label={`Ubah ${label.toLowerCase()}`}
        >
          {body}
        </button>
      ) : (
        <div className={cn(ROW, "hover:bg-transparent")}>{body}</div>
      )}
    </li>
  );
}

/** Baris menu: ikon, label, chevron. Bisa tautan, tombol, atau kontrol di kanan. */
function MenuRow({
  icon,
  label,
  hint,
  to,
  onClick,
  trailing,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  tone?: "danger";
}) {
  const body = (
    <>
      <IconTile icon={icon} tone={tone === "danger" ? "danger" : "accent"} />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block text-sm font-semibold",
            tone === "danger" ? "text-destructive" : "text-foreground",
          )}
        >
          {label}
        </span>
        {hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      {trailing ?? (
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
    </>
  );
  return (
    <li className="border-b border-border last:border-b-0">
      {to ? (
        <Link to={to} className={ROW}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={ROW}>
          {body}
        </button>
      ) : (
        <div className={cn(ROW, "hover:bg-transparent")}>{body}</div>
      )}
    </li>
  );
}

function ProfilSaya() {
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchProfile = useServerFn(getMyProfile);
  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchCredit = useServerFn(getMyCredit);
  const saveProfile = useServerFn(updateMyProfile);
  const fetchSocial = useServerFn(getSocialBootstrap);
  const fetchCreator = useServerFn(getPublicCreatorProfile);
  const [editorOpen, setEditorOpen] = useState(false);
  const socialQ = useQuery({
    queryKey: ["social-bootstrap"],
    queryFn: () => fetchSocial({}),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const handle = socialQ.data?.me?.handle;
  const creatorQ = useQuery({
    queryKey: ["my-threads-profile", handle ?? ""],
    queryFn: () => fetchCreator({ data: { handle: handle! } }),
    enabled: Boolean(handle),
  });
  const creator = creatorQ.data?.creator ?? socialQ.data?.me;
  const banner = creator?.bannerUrl;

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ["my-profile"],
    queryFn: () => fetchProfile({}),
  });
  const { data: summary } = useQuery({
    queryKey: ["customer-summary"],
    queryFn: () => fetchSummary({}),
  });
  const { data: credit } = useQuery({ queryKey: ["my-credit"], queryFn: () => fetchCredit({}) });

  const [editing, setEditing] = useState<EditTarget>(null);
  const [draft, setDraft] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const profile = (data as any)?.profile;
  const fullName: string = profile?.full_name ?? "";
  const phone: string = profile?.phone ?? "";
  const email: string = profile?.email ?? user?.email ?? "";
  const emailNotifications = profile?.email_notifications_enabled !== false;
  const whatsappNotifications = profile?.whatsapp_notifications_enabled !== false;

  const profileMutation = useMutation({
    mutationFn: async (patch: {
      fullName?: string;
      phone?: string;
      emailNotificationsEnabled?: boolean;
      whatsappNotificationsEnabled?: boolean;
    }) =>
      saveProfile({
        data: {
          fullName: (patch.fullName ?? fullName).trim(),
          phone: (patch.phone ?? phone).trim(),
          emailNotificationsEnabled: patch.emailNotificationsEnabled ?? emailNotifications,
          whatsappNotificationsEnabled: patch.whatsappNotificationsEnabled ?? whatsappNotifications,
        },
      }),
    onSuccess: async (res: any) => {
      if (!res?.ok) {
        toast.error(res?.error ?? "Profil gagal disimpan.");
        return;
      }
      toast.success("Profil tersimpan.");
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["my-profile"] });
    },
    onError: () => toast.error("Nama minimal 2 karakter dan nomor telepon harus valid."),
  });

  const runChangePassword = useServerFn(changeMyPassword);
  const runPortalSignOut = useServerFn(adminPortalSignOut);
  const passwordMutation = useMutation({
    mutationFn: async () => {
      const res = await runChangePassword({
        data: { currentPassword, newPassword: password },
      });
      if (!res.ok) {
        throw new Error(res.error);
      }
      if (res.accessToken && res.refreshToken) {
        await supabase.auth.setSession({
          access_token: res.accessToken,
          refresh_token: res.refreshToken,
        });
      }
    },
    onSuccess: () => {
      setCurrentPassword("");
      setPassword("");
      setConfirm("");
      setEditing(null);
      toast.success("Kata sandi diperbarui. Sesi di perangkat lain telah dikeluarkan.");
    },
    onError: (err: unknown) =>
      toast.error(toSafeUiErrorMessage(err, "Kata sandi gagal diperbarui.")),
  });

  async function handleSignOut() {
    await runPortalSignOut({}).catch(() => {});
    clearUserBrowserStorage();
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  function openEdit(target: Exclude<EditTarget, null>) {
    setDraft(target === "name" ? fullName : target === "phone" ? phone : "");
    if (target === "password") {
      setCurrentPassword("");
      setPassword("");
      setConfirm("");
    }
    setEditing(target);
  }

  // Pintasan akun: ditampilkan sebagai kartu kecil geser horizontal (angka hanya bila ada datanya).
  const shortcuts: { to: string; icon: LucideIcon; label: string; meta?: string }[] = [
    {
      to: "/dashboard/pesanan",
      icon: ReceiptText,
      label: "Pesanan",
      meta: summary ? `${summary.activeOrders ?? 0} aktif` : undefined,
    },
    {
      to: "/dashboard/produk-saya",
      icon: Download,
      label: "Produk saya",
      meta: summary ? `${summary.entitlements ?? 0} produk` : undefined,
    },
    {
      to: "/dashboard/saldo",
      icon: Wallet,
      label: "Saldo",
      meta: credit ? formatRupiah(credit.balance ?? 0) : undefined,
    },
    { to: "/dashboard/chat", icon: MessagesSquare, label: "Chat" },
    { to: "/dashboard/disukai", icon: Heart, label: "Disukai" },
    { to: "/dashboard/po", icon: MessageSquarePlus, label: "PO Custom" },
  ];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-8">
      <header className="flex items-start gap-3 border-b border-border/80 pb-5 sm:gap-4">
        <Link
          to="/dashboard/profil"
          aria-label="Kembali ke profil Teras"
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-border/90 bg-transparent text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Link>
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] text-foreground sm:text-3xl">
            Pengaturan
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Kelola profil Teras, privasi, dan akun Ebrystore.
          </p>
        </div>
      </header>

      <section aria-labelledby="threads-profile-heading" className="border-b border-border/80 pb-7">
        <div className="relative h-28 overflow-hidden rounded-2xl border border-border/80 bg-surface sm:h-36">
          {isRenderableImageUrl(banner) ? (
            <img
              src={banner}
              alt=""
              className="size-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="ebry-saas-hero-wash size-full bg-surface" />
          )}
        </div>
        <div className="px-1 sm:px-2">
          {creator ? (
            <div className="relative -mt-6 flex flex-wrap items-end justify-between gap-3">
              <div className="min-w-0">
                <AuthorAvatar
                  displayName={creator.displayName}
                  avatarUrl={creator.avatarUrl}
                  size="lg"
                />
                <h2
                  id="threads-profile-heading"
                  className="mt-2 font-display text-lg font-semibold tracking-tight wrap-anywhere"
                >
                  {creator.displayName}
                </h2>
                <p className="text-sm text-muted-foreground wrap-anywhere">@{creator.handle}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                data-profile-editor-trigger
                className="min-h-11"
                onClick={() => setEditorOpen(true)}
                disabled={creatorQ.isPending}
              >
                <Pencil aria-hidden="true" /> Edit profil
              </Button>
            </div>
          ) : (
            <div className="pt-4">
              <h2 id="threads-profile-heading" className="font-semibold">
                Profil Teras
              </h2>
              {socialQ.isPending ? (
                <p role="status" className="mt-1 text-sm text-muted-foreground">
                  Memuat profil...
                </p>
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="text-sm text-muted-foreground">Profil Teras belum bisa dimuat.</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => void socialQ.refetch()}
                  >
                    Coba lagi
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
      {creator ? (
        <ThreadsProfileEditor creator={creator} open={editorOpen} onOpenChange={setEditorOpen} />
      ) : null}

      <section aria-labelledby="privacy-heading" className="border-b border-border/80 pb-6">
        <h2
          id="privacy-heading"
          className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
        >
          Privasi Teras
        </h2>
        <div className="border-t border-border/70">
          <ThreadsOnlineSetting />
        </div>
      </section>

      {isPending ? <CardSkeleton rows={3} /> : null}
      {error ? <ErrorState onRetry={() => refetch()} /> : null}

      {data ? (
        <>
          <section aria-labelledby="info-heading" className="border-b border-border/80 pb-6">
            <h2
              id="info-heading"
              className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            >
              Akun Ebrystore
            </h2>
            <ul className="border-t border-border/70">
              <InfoRow
                icon={UserRound}
                label="Nama untuk transaksi"
                value={fullName}
                placeholder="Tambahkan nama"
                onEdit={() => openEdit("name")}
              />
              <InfoRow
                icon={Phone}
                label="Nomor WhatsApp"
                value={phone}
                placeholder="Tambahkan nomor"
                onEdit={() => openEdit("phone")}
              />
              <InfoRow
                icon={Mail}
                label="Email"
                value={email}
                trailing={
                  <Lock
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-label="Email login tidak dapat diubah sendiri"
                  />
                }
              />
            </ul>
          </section>

          <section aria-labelledby="shortcut-heading" className="border-b border-border/80 pb-7">
            <div className="mb-3 flex items-center justify-between">
              <h2
                id="shortcut-heading"
                className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
              >
                Aktivitas saya
              </h2>
              <Link
                to="/dashboard"
                className="inline-flex min-h-11 items-center gap-0.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Beranda
                <ChevronRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
            <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border/80 bg-border/80 sm:grid-cols-3">
              {shortcuts.map((s) => (
                <li key={s.to} className="bg-background">
                  <Link
                    to={s.to}
                    className="flex h-full min-h-20 flex-col justify-between gap-2.5 p-3.5 transition-colors hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <s.icon className="size-4 text-primary" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {s.label}
                      </span>
                      {s.meta ? (
                        <span className="block truncate text-[11px] tabular-nums text-muted-foreground">
                          {s.meta}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="security-heading" className="border-b border-border/80 pb-6">
            <h2
              id="security-heading"
              className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
            >
              Keamanan &amp; preferensi
            </h2>
            <ul className="border-t border-border/70">
              <MenuRow
                icon={KeyRound}
                label="Ubah kata sandi"
                hint="Minimal 8 karakter yang unik"
                onClick={() => openEdit("password")}
              />
              <li className="border-b border-border/80 last:border-b-0">
                <label htmlFor="email-notif" className={cn(ROW, "cursor-pointer")}>
                  <IconTile icon={BellRing} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Email transaksi</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Pembayaran diterima, pesanan selesai, refund
                    </span>
                  </span>
                  <Switch
                    id="email-notif"
                    checked={emailNotifications}
                    disabled={profileMutation.isPending}
                    onCheckedChange={(v) =>
                      profileMutation.mutate({ emailNotificationsEnabled: v })
                    }
                  />
                </label>
              </li>
              <li className="border-b border-border/80 last:border-b-0">
                <label htmlFor="wa-notif" className={cn(ROW, "cursor-pointer")}>
                  <IconTile icon={Phone} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">WhatsApp transaksi &amp; produk</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Kirim status bayar dan produk digital ke Nomor WhatsApp profil
                    </span>
                  </span>
                  <Switch
                    id="wa-notif"
                    checked={whatsappNotifications}
                    disabled={profileMutation.isPending}
                    onCheckedChange={(v) =>
                      profileMutation.mutate({ whatsappNotificationsEnabled: v })
                    }
                  />
                </label>
              </li>
              <WebPushSettingsItem />
              <MenuRow
                icon={LifeBuoy}
                label="Bantuan"
                hint="Panduan dan kontak tim"
                to="/bantuan"
              />
            </ul>
          </section>

          <ul className="border-b border-border/80 pb-2">
            <MenuRow
              icon={LogOut}
              label="Keluar dari akun"
              tone="danger"
              onClick={() => void handleSignOut()}
              trailing={<span />}
            />
          </ul>
        </>
      ) : null}

      {/* Lembar edit dari bawah: satu bidang per lembar supaya fokus di HP. */}
      <Sheet
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) {
            setCurrentPassword("");
            setPassword("");
            setConfirm("");
            setEditing(null);
          }
        }}
      >
        <SheetContent
          side="bottom"
          className="mx-auto max-w-lg rounded-t-3xl pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <span
            aria-hidden="true"
            className="mx-auto -mt-2 mb-1 block h-1.5 w-10 rounded-full bg-border"
          />
          {editing === "password" ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!currentPassword) return toast.error("Masukkan kata sandi saat ini.");
                if (password.length < 8) return toast.error("Kata sandi minimal 8 karakter.");
                if (password !== confirm) return toast.error("Konfirmasi kata sandi tidak sama.");
                passwordMutation.mutate();
              }}
            >
              <SheetHeader className="text-left">
                <SheetTitle>Ubah kata sandi</SheetTitle>
                <SheetDescription>
                  Verifikasi kata sandi saat ini lalu masukkan kata sandi baru minimal 8 karakter.
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-1.5">
                <Label htmlFor="current-password">Kata sandi saat ini</Label>
                <Input
                  id="current-password"
                  type="password"
                  className="min-h-11"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-password">Kata sandi baru</Label>
                <Input
                  id="new-password"
                  type="password"
                  className="min-h-11"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-password">Ulangi kata sandi</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  className="min-h-11"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
              <Button
                type="submit"
                className="min-h-11 w-full"
                disabled={passwordMutation.isPending}
              >
                {passwordMutation.isPending ? "Memperbarui…" : "Perbarui kata sandi"}
              </Button>
            </form>
          ) : editing ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                profileMutation.mutate(editing === "name" ? { fullName: draft } : { phone: draft });
              }}
            >
              <SheetHeader className="text-left">
                <SheetTitle>{editing === "name" ? "Nama lengkap" : "Nomor WhatsApp"}</SheetTitle>
                <SheetDescription>
                  {editing === "name"
                    ? "Nama yang tampil di pesanan dan chat."
                    : "Dipakai tim dan penjual untuk menghubungi soal pesanan."}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-1.5">
                <Label htmlFor="profile-field" className="sr-only">
                  {editing === "name" ? "Nama lengkap" : "Nomor WhatsApp"}
                </Label>
                <Input
                  id="profile-field"
                  autoFocus
                  className="min-h-11"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={editing === "name" ? "Nama sesuai identitas" : "08xxxxxxxxxx"}
                  inputMode={editing === "phone" ? "tel" : undefined}
                  autoComplete={editing === "name" ? "name" : "tel"}
                  maxLength={editing === "name" ? 120 : 20}
                />
              </div>
              <Button
                type="submit"
                className="min-h-11 w-full"
                disabled={profileMutation.isPending}
              >
                {profileMutation.isPending ? "Menyimpan…" : "Simpan"}
              </Button>
            </form>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
