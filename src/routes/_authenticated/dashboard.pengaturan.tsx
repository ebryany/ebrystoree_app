import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  MetaArrowUpRightIcon as ArrowUpRight,
  MetaBellIcon as BellRing,
  MetaChatDotsIcon as MessageSquarePlus,
  MetaChatsCircleIcon as MessagesSquare,
  MetaChevronLeftIcon as ChevronLeft,
  MetaChevronRightIcon as ChevronRight,
  MetaDownloadIcon as Download,
  MetaEyeIcon as Eye,
  MetaEyeSlashIcon as EyeOff,
  MetaHeartIcon as Heart,
  MetaKeyIcon as KeyRound,
  MetaLifebuoyIcon as LifeBuoy,
  MetaLockIcon as Lock,
  MetaMailIcon as Mail,
  MetaPencilIcon as Pencil,
  MetaPhoneIcon as Phone,
  MetaReceiptIcon as ReceiptText,
  MetaSignOutIcon as LogOut,
  MetaUserIcon as UserRound,
  MetaWalletIcon as Wallet,
  type MetaIconComponent,
} from "@/components/icons/meta-icons";
import { toast } from "sonner";

import { AuthorAvatar } from "@/components/threads/thread-card";
import { ThreadsOnlineSetting } from "@/components/threads/threads-online";
import { TerasProfileEditorInline } from "@/components/threads/threads-profile-editor";
import { WebPushSettingsItem } from "@/components/ebry/web-push-panel";
import { CardSkeleton, ErrorState } from "@/components/ebry/states";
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

type EditSection = "profil" | "name" | "phone" | "password";

function parseEditSearch(raw: unknown): EditSection | undefined {
  if (raw === "profil" || raw === "name" || raw === "phone" || raw === "password") {
    return raw;
  }
  return undefined;
}

export const Route = createFileRoute("/_authenticated/dashboard/pengaturan")({
  validateSearch: (search: Record<string, unknown>): { edit?: EditSection } => {
    const edit = parseEditSearch(search.edit);
    return edit ? { edit } : {};
  },
  head: () => ({
    meta: [
      { title: "Pengaturan Teras | Ebrystore" },
      {
        name: "description",
        content: "Kelola profil Teras, privasi, nomor telepon, dan keamanan akun Ebrystore Anda.",
      },
      { property: "og:title", content: "Pengaturan Teras | Ebrystore" },
      { property: "og:description", content: "Perbarui data profil Teras dan kata sandi akun Anda." },
      { property: "og:type", content: "website" },
      { property: "twitter:card", content: "summary" },
      { property: "robots", content: "noindex" },
    ],
  }),
  component: PengaturanTerasPage,
});

/** Ikon aksen bersih bergaya Dark Precision SaaS (tanpa kotak dekoratif berat). */
function IosIconChip({
  icon: Icon,
  tone = "neutral",
}: {
  icon: MetaIconComponent;
  tone?: "neutral" | "danger";
}) {
  return (
    <span
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-lg",
        tone === "danger"
          ? "bg-destructive/10 text-destructive"
          : "bg-surface text-foreground/85",
      )}
    >
      <Icon className="size-[17px]" aria-hidden="true" />
    </span>
  );
}

const IOS_ROW =
  "ios-press flex min-h-[56px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-surface/80 active:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function SettingsGroup({
  id,
  label,
  trailing,
  children,
}: {
  id: string;
  label: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2
          id={id}
          className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
        >
          {label}
        </h2>
        {trailing}
      </div>
      <div className="teras-ios-glass-card overflow-hidden">{children}</div>
    </section>
  );
}

function InfoRow({
  icon,
  label,
  value,
  placeholder,
  onEdit,
  trailing,
}: {
  icon: MetaIconComponent;
  label: string;
  value: string | null | undefined;
  placeholder?: string;
  onEdit?: () => void;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      <IosIconChip icon={icon} />
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] font-medium text-muted-foreground">{label}</span>
        <span
          className={cn(
            "block truncate text-[14px] leading-snug",
            value ? "font-semibold text-foreground" : "font-normal text-muted-foreground",
          )}
        >
          {value || placeholder || "-"}
        </span>
      </span>
      {trailing ??
        (onEdit ? (
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground/70"
            aria-hidden="true"
          />
        ) : null)}
    </>
  );

  return (
    <li className="border-b border-border/55 last:border-b-0">
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className={IOS_ROW}
          aria-label={`Ubah ${label.toLowerCase()}`}
        >
          {body}
        </button>
      ) : (
        <div className={cn(IOS_ROW, "hover:bg-transparent active:scale-100")}>{body}</div>
      )}
    </li>
  );
}

function MenuRow({
  icon,
  label,
  hint,
  to,
  onClick,
  trailing,
  tone,
}: {
  icon: MetaIconComponent;
  label: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  tone?: "danger";
}) {
  const body = (
    <>
      <IosIconChip icon={icon} tone={tone === "danger" ? "danger" : "neutral"} />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block text-[14px] font-semibold leading-snug",
            tone === "danger" ? "text-destructive" : "text-foreground",
          )}
        >
          {label}
        </span>
        {hint ? (
          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{hint}</span>
        ) : null}
      </span>
      {trailing ?? (
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
      )}
    </>
  );

  return (
    <li className="border-b border-border/55 last:border-b-0">
      {to ? (
        <Link to={to} className={IOS_ROW}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={IOS_ROW}>
          {body}
        </button>
      ) : (
        <div className={cn(IOS_ROW, "hover:bg-transparent active:scale-100")}>{body}</div>
      )}
    </li>
  );
}

const SECTION_TITLE: Record<EditSection, { title: string; subtitle: string }> = {
  profil: {
    title: "Edit Profil Teras",
    subtitle: "Ubah foto, sampul, nama tampilan, username, dan bio langsung di halaman ini.",
  },
  name: {
    title: "Nama Transaksi",
    subtitle: "Nama yang digunakan pada pesanan, struk, dan chat toko Ebrystore.",
  },
  phone: {
    title: "Nomor WhatsApp",
    subtitle: "Digunakan untuk notifikasi transaksi dan koordinasi pesanan Anda.",
  },
  password: {
    title: "Ubah Kata Sandi",
    subtitle: "Gunakan minimal 8 karakter unik agar akun Anda tetap aman.",
  },
};

function PengaturanTerasPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const queryClient = useQueryClient();

  const fetchProfile = useServerFn(getMyProfile);
  const fetchSummary = useServerFn(getCustomerSummary);
  const fetchCredit = useServerFn(getMyCredit);
  const saveProfile = useServerFn(updateMyProfile);
  const fetchSocial = useServerFn(getSocialBootstrap);
  const fetchCreator = useServerFn(getPublicCreatorProfile);

  const [activeEdit, setActiveEdit] = useState<EditSection | null>(search.edit ?? null);
  const [cameFromProfile] = useState(() => search.edit === "profil");
  const [draft, setDraft] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);

  useEffect(() => {
    if (search.edit) setActiveEdit(search.edit);
  }, [search.edit]);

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
      toast.success("Pengaturan akun tersimpan.");
      closeInlineEditor();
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
      closeInlineEditor();
      toast.success("Kata sandi diperbarui. Sesi di perangkat lain telah dikeluarkan.");
    },
    onError: (err: unknown) =>
      toast.error(toSafeUiErrorMessage(err, "Kata sandi gagal diperbarui.")),
  });

  async function handleSignOut() {
    await runPortalSignOut({}).catch(() => { });
    clearUserBrowserStorage();
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  function openInlineEditor(target: EditSection) {
    if (target === "name") setDraft(fullName);
    else if (target === "phone") setDraft(phone);
    else if (target === "password") {
      setCurrentPassword("");
      setPassword("");
      setConfirm("");
      setShowCurrentPw(false);
      setShowNewPw(false);
    }
    setActiveEdit(target);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeInlineEditor() {
    setActiveEdit(null);
    if (search.edit) {
      void navigate({ to: "/dashboard/pengaturan", search: {}, replace: true });
    }
  }

  function handleBackFromEdit() {
    if (activeEdit === "profil" && cameFromProfile) {
      void navigate({ to: "/dashboard/profil" });
      return;
    }
    closeInlineEditor();
  }

  const shortcuts: { to: string; icon: MetaIconComponent; label: string; meta?: string }[] = [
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

  const activeMeta = activeEdit ? SECTION_TITLE[activeEdit] : null;

  return (
    <div className="mx-auto w-full max-w-[740px] space-y-5 pb-8">
      {/* Sticky Header Bar selaras dengan Notifikasi & Beranda */}
      <header className="teras-ios-glass-bar sticky top-[56px] z-20 -mx-4 flex items-center gap-3 border-b border-border px-4 py-3 md:static md:mx-0 md:rounded-xl md:border md:border-border md:bg-card md:px-4 md:py-3.5">
        {activeEdit ? (
          <button
            type="button"
            onClick={handleBackFromEdit}
            aria-label={
              activeEdit === "profil" && cameFromProfile
                ? "Kembali ke profil Teras"
                : "Kembali ke Pengaturan"
            }
            className="ios-press grid size-9 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
        ) : (
          <Link
            to="/dashboard/profil"
            aria-label="Kembali ke profil Teras"
            className="ios-press grid size-9 shrink-0 place-items-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Link>
        )}

        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[19px] font-bold tracking-[-0.025em] text-foreground sm:text-[21px] [text-wrap:balance]">
            {activeMeta ? activeMeta.title : "Pengaturan"}
          </h1>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {activeMeta ? activeMeta.subtitle : "Profil Teras, privasi, dan akun Ebrystore."}
          </p>
        </div>
      </header>

      {/* Mode edit inline (tanpa pop-up/modal) bergaya iOS Settings push view */}
      {activeEdit === "profil" ? (
        creator ? (
          <TerasProfileEditorInline
            creator={creator}
            onCancel={handleBackFromEdit}
            onSaved={() => {
              if (cameFromProfile) {
                void navigate({ to: "/dashboard/profil" });
              } else {
                closeInlineEditor();
              }
            }}
          />
        ) : (
          <div className="teras-ios-glass-card p-6 text-center">
            {socialQ.isPending || creatorQ.isPending ? (
              <p role="status" className="text-sm text-muted-foreground">
                Memuat editor profil Teras...
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Profil Teras belum dapat dimuat saat ini.
                </p>
                <button
                  type="button"
                  onClick={() => void socialQ.refetch()}
                  className="ios-press inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Coba lagi
                </button>
              </div>
            )}
          </div>
        )
      ) : activeEdit === "name" || activeEdit === "phone" ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            profileMutation.mutate(
              activeEdit === "name" ? { fullName: draft } : { phone: draft },
            );
          }}
        >
          <div className="teras-ios-glass-card p-4 sm:p-5">
            <label
              htmlFor="inline-profile-field"
              className="block text-xs font-semibold text-muted-foreground"
            >
              {activeEdit === "name" ? "Nama untuk transaksi" : "Nomor WhatsApp"}
            </label>
            <p id="inline-profile-hint" className="mt-0.5 text-xs text-muted-foreground">
              {activeEdit === "name"
                ? "Tampil pada invoice pesanan dan chat dengan penjual."
                : "Contoh format: 08xxxxxxxxxx untuk notifikasi dan pengiriman produk."}
            </p>
            <input
              id="inline-profile-field"
              autoFocus
              required={activeEdit === "name"}
              minLength={activeEdit === "name" ? 2 : undefined}
              maxLength={activeEdit === "name" ? 120 : 20}
              inputMode={activeEdit === "phone" ? "tel" : undefined}
              autoComplete={activeEdit === "name" ? "name" : "tel"}
              aria-describedby="inline-profile-hint"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={activeEdit === "name" ? "Nama sesuai identitas" : "08xxxxxxxxxx"}
              className="mt-2.5 min-h-12 w-full rounded-xl border border-border/80 bg-background px-3.5 text-base font-medium text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={closeInlineEditor}
              disabled={profileMutation.isPending}
              className="ios-press inline-flex min-h-11 items-center justify-center rounded-xl border border-border/80 bg-card px-5 text-sm font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={profileMutation.isPending}
              className="ios-press inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:opacity-92 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {profileMutation.isPending ? "Menyimpan..." : "Simpan perubahan"}
            </button>
          </div>
        </form>
      ) : activeEdit === "password" ? (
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
          <div className="teras-ios-glass-card divide-y divide-border/55 overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5">
              <label
                htmlFor="current-password"
                className="block text-xs font-semibold text-muted-foreground"
              >
                Kata sandi saat ini
              </label>
              <div className="relative mt-1.5">
                <input
                  id="current-password"
                  type={showCurrentPw ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="min-h-12 w-full rounded-xl border border-border/80 bg-background pl-3.5 pr-12 text-base text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                  type="button"
                  aria-pressed={showCurrentPw}
                  aria-label={showCurrentPw ? "Sembunyikan kata sandi saat ini" : "Tampilkan kata sandi saat ini"}
                  onClick={() => setShowCurrentPw((v) => !v)}
                  className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showCurrentPw ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="px-4 py-3.5 sm:px-5">
              <label
                htmlFor="new-password"
                className="block text-xs font-semibold text-muted-foreground"
              >
                Kata sandi baru
              </label>
              <p id="new-pw-hint" className="mt-0.5 text-[11.5px] text-muted-foreground">
                Minimal 8 karakter. Sesi login di perangkat lain akan otomatis keluar.
              </p>
              <div className="relative mt-1.5">
                <input
                  id="new-password"
                  type={showNewPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  aria-describedby="new-pw-hint"
                  required
                  className="min-h-12 w-full rounded-xl border border-border/80 bg-background pl-3.5 pr-12 text-base text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                  type="button"
                  aria-pressed={showNewPw}
                  aria-label={showNewPw ? "Sembunyikan kata sandi baru" : "Tampilkan kata sandi baru"}
                  onClick={() => setShowNewPw((v) => !v)}
                  className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showNewPw ? (
                    <EyeOff className="size-4" aria-hidden="true" />
                  ) : (
                    <Eye className="size-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div className="px-4 py-3.5 sm:px-5">
              <label
                htmlFor="confirm-password"
                className="block text-xs font-semibold text-muted-foreground"
              >
                Ulangi kata sandi baru
              </label>
              <input
                id="confirm-password"
                type={showNewPw ? "text" : "password"}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
                className="mt-1.5 min-h-12 w-full rounded-xl border border-border/80 bg-background px-3.5 text-base text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={closeInlineEditor}
              disabled={passwordMutation.isPending}
              className="ios-press inline-flex min-h-11 items-center justify-center rounded-xl border border-border/80 bg-card px-5 text-sm font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={passwordMutation.isPending}
              className="ios-press inline-flex min-h-11 items-center justify-center rounded-full bg-[#C6F432] px-6 text-sm font-semibold text-[#08090A] hover:bg-[#B8E622] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {passwordMutation.isPending ? "Memperbarui..." : "Perbarui kata sandi"}
            </button>
          </div>
        </form>
      ) : (
        /* Tampilan utama Pengaturan Dark Precision SaaS */
        <>
          {/* Kartu Identitas Teras */}
          <section aria-labelledby="teras-profile-card-heading" className="teras-ios-glass-card overflow-hidden">
            {isRenderableImageUrl(banner) ? (
              <div className="h-24 w-full overflow-hidden border-b border-border/70 bg-surface sm:h-28">
                <img
                  src={banner}
                  alt=""
                  className="size-full object-cover object-center"
                  referrerPolicy="no-referrer"
                />
              </div>
            ) : null}

            <div className="p-4 sm:p-5">
              {creator ? (
                <div className="flex items-center gap-3.5">
                  <AuthorAvatar
                    displayName={creator.displayName}
                    avatarUrl={creator.avatarUrl}
                    size="lg"
                  />
                  <div className="min-w-0 flex-1">
                    <h2
                      id="teras-profile-card-heading"
                      className="truncate font-display text-[17px] font-bold leading-snug tracking-[-0.02em] text-foreground"
                    >
                      {creator.displayName}
                    </h2>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium text-muted-foreground">
                        @{creator.handle}
                      </span>
                      <span className="inline-flex items-center rounded-md border border-border/75 bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                        teras
                      </span>
                    </div>
                    {creator.bio ? (
                      <p className="mt-1 line-clamp-1 text-xs text-muted-foreground/90">
                        {creator.bio}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    data-profile-editor-trigger
                    onClick={() => openInlineEditor("profil")}
                    disabled={creatorQ.isPending}
                    className="ios-press inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#0A0A0B] px-3.5 text-xs font-semibold text-[#FBFBFA] transition-colors hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-[#C6F432] dark:text-[#08090A] dark:hover:bg-[#B8E622]"
                  >
                    <Pencil active className="size-3.5" aria-hidden="true" />
                    <span>Edit profil</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 id="teras-profile-card-heading" className="text-sm font-semibold text-foreground">
                      Profil Teras
                    </h2>
                    <p role="status" className="mt-0.5 text-xs text-muted-foreground">
                      {socialQ.isPending
                        ? "Memuat profil Teras..."
                        : "Profil Teras belum dapat dimuat."}
                    </p>
                  </div>
                  {!socialQ.isPending ? (
                    <button
                      type="button"
                      onClick={() => void socialQ.refetch()}
                      className="ios-press inline-flex min-h-10 items-center rounded-full border border-border/80 px-3.5 text-xs font-semibold text-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Coba lagi
                    </button>
                  ) : null}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 divide-x divide-border/55 border-t border-border/55 bg-foreground/[0.018] dark:bg-white/[0.02]">
              <Link
                to="/dashboard/profil"
                className="ios-press flex min-h-11 items-center justify-between gap-2 px-4 text-xs font-semibold text-foreground/85 transition-colors hover:bg-foreground/[0.03] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="truncate">Lihat profil Teras</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
              <Link
                to="/dashboard/saldo"
                className="ios-press flex min-h-11 items-center justify-between gap-2 px-4 text-xs font-semibold text-foreground/85 transition-colors hover:bg-foreground/[0.03] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="truncate tabular-nums">
                  {credit ? formatRupiah(credit.balance ?? 0) : "Saldo Ebrystore"}
                </span>
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </div>
          </section>

          <SettingsGroup id="privacy-heading" label="Privasi Teras">
            <ThreadsOnlineSetting />
          </SettingsGroup>

          {isPending ? <CardSkeleton rows={3} /> : null}
          {error ? <ErrorState onRetry={() => refetch()} /> : null}

          {data ? (
            <>
              <SettingsGroup id="info-heading" label="Akun Ebrystore">
                <ul>
                  <InfoRow
                    icon={UserRound}
                    label="Nama untuk transaksi"
                    value={fullName}
                    placeholder="Tambahkan nama"
                    onEdit={() => openInlineEditor("name")}
                  />
                  <InfoRow
                    icon={Phone}
                    label="Nomor WhatsApp"
                    value={phone}
                    placeholder="Tambahkan nomor"
                    onEdit={() => openInlineEditor("phone")}
                  />
                  <InfoRow
                    icon={Mail}
                    label="Email login"
                    value={email}
                    trailing={
                      <Lock
                        className="size-4 shrink-0 text-muted-foreground/75"
                        aria-label="Email login tidak dapat diubah sendiri"
                      />
                    }
                  />
                </ul>
              </SettingsGroup>

              <section aria-labelledby="shortcut-heading" className="space-y-2">
                <div className="flex items-center justify-between gap-3 px-2">
                  <h2
                    id="shortcut-heading"
                    className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/85"
                  >
                    Aktivitas saya
                  </h2>
                  <Link
                    to="/dashboard"
                    className="inline-flex min-h-9 items-center gap-0.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Beranda Teras
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
                <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {shortcuts.map((s) => (
                    <li key={s.to} className="min-w-0">
                      <Link
                        to={s.to}
                        className="teras-ios-glass-card ios-press flex h-full min-h-[82px] flex-col justify-between gap-2.5 p-3.5 transition-colors hover:border-foreground/30 hover:bg-surface/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <IosIconChip icon={s.icon} />
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-semibold text-foreground">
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

              <SettingsGroup id="security-heading" label="Keamanan & preferensi">
                <ul>
                  <MenuRow
                    icon={KeyRound}
                    label="Ubah kata sandi"
                    hint="Minimal 8 karakter yang unik"
                    onClick={() => openInlineEditor("password")}
                  />
                  <li className="border-b border-border/55 last:border-b-0">
                    <label htmlFor="email-notif" className={cn(IOS_ROW, "cursor-pointer")}>
                      <IosIconChip icon={BellRing} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-foreground">
                          Email transaksi
                        </span>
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
                  <li className="border-b border-border/55 last:border-b-0">
                    <label htmlFor="wa-notif" className={cn(IOS_ROW, "cursor-pointer")}>
                      <IosIconChip icon={Phone} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14px] font-semibold text-foreground">
                          WhatsApp transaksi &amp; produk
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          Kirim status bayar dan produk digital ke Nomor WhatsApp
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
                    hint="Panduan dan kontak tim Ebrystore"
                    to="/bantuan"
                  />
                </ul>
              </SettingsGroup>

              <div className="teras-ios-glass-card overflow-hidden">
                <ul>
                  <MenuRow
                    icon={LogOut}
                    label="Keluar dari akun"
                    tone="danger"
                    onClick={() => void handleSignOut()}
                    trailing={<span />}
                  />
                </ul>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
