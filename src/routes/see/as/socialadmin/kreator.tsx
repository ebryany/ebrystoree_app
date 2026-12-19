import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AtSign, BadgeCheck, Gavel, Search, ShieldOff } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  formatAdminDateTime,
  SocialConfirmDialog,
  SocialMigrationBanner,
  SocialPageHeader,
  SocialTableRegion,
} from "@/components/social-admin/social-admin-primitives";
import {
  SocialCustomBadgeChips,
  SocialVerificationBadge,
} from "@/components/threads/social-verification-badge";
import {
  listSocialCreatorsAdmin,
  manageSocialSanctionAdmin,
  setSocialUserVerificationAdmin,
} from "@/lib/social-admin.functions";
import {
  SOCIAL_CUSTOM_BADGE_META,
  SOCIAL_SANCTION_LABELS,
  type SocialCustomBadge,
  type SocialSanctionType,
  type SocialVerificationTier,
} from "@/lib/social-threads.shared";

export const Route = createFileRoute("/see/as/socialadmin/kreator")({
  component: SocialAdminCreatorsPage,
});

function SocialAdminCreatorsPage() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listSocialCreatorsAdmin);
  const sanctionFn = useServerFn(manageSocialSanctionAdmin);
  const verifyFn = useServerFn(setSocialUserVerificationAdmin);
  const captionId = useId();

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "verified" | "sanctioned" | "review_flagged">("all");
  const [mutating, setMutating] = useState(false);

  // Modal state: sanksi, cabut sanksi, reset handle, atau direct grant Centang Biru
  const [dialogMode, setDialogMode] = useState<
    | null
    | { mode: "sanction"; userId: string; handle: string }
    | { mode: "revoke_sanction"; sanctionId: string; handle: string; label: string }
    | { mode: "reset_handle"; userId: string; handle: string }
    | {
        mode: "verify";
        userId: string;
        handle: string;
        currentTier: SocialVerificationTier;
        currentLabel: string;
        currentLock: boolean;
        currentBadges: SocialCustomBadge[];
      }
  >(null);

  const [sanctionType, setSanctionType] = useState<SocialSanctionType>("mute_post");
  const [durationHours, setDurationHours] = useState("24");
  const [revokeVerifOnSuspend, setRevokeVerifOnSuspend] = useState(true);
  const [replacementHandle, setReplacementHandle] = useState("");

  const [grantTier, setGrantTier] = useState<SocialVerificationTier>("verified_blue");
  const [grantLabel, setGrantLabel] = useState("");
  const [grantLock, setGrantLock] = useState(true);
  const [grantBadges, setGrantBadges] = useState<SocialCustomBadge[]>([]);

  const query = useQuery({
    queryKey: ["social-admin-creators", search, filter],
    queryFn: () => listFn({ data: { search, filter, limit: 50 } }),
    staleTime: 15_000,
  });

  const data =
    query.data && !("forbidden" in query.data && query.data.forbidden) && "items" in query.data
      ? query.data
      : null;

  async function handleConfirm(reason: string) {
    if (!dialogMode) return;
    setMutating(true);
    try {
      let res: any;
      if (dialogMode.mode === "sanction") {
        res = await sanctionFn({
          data: {
            mode: "issue",
            userId: dialogMode.userId,
            sanctionType,
            durationHours:
              durationHours === "permanent" ? null : Math.max(1, Number(durationHours) || 24),
            revokeVerificationOnSuspend: revokeVerifOnSuspend,
            reason,
          },
        });
      } else if (dialogMode.mode === "revoke_sanction") {
        res = await sanctionFn({
          data: { mode: "revoke", sanctionId: dialogMode.sanctionId, reason },
        });
      } else if (dialogMode.mode === "reset_handle") {
        res = await sanctionFn({
          data: {
            mode: "reset_handle",
            userId: dialogMode.userId,
            newHandle: replacementHandle.trim(),
            reason,
          },
        });
      } else {
        res = await verifyFn({
          data: {
            userId: dialogMode.userId,
            verificationTier: grantTier,
            verificationLabel: grantLabel.trim() || null,
            lockHandle: grantLock,
            clearReviewFlag: true,
            customBadges: grantBadges,
            reason,
          },
        });
      }

      if (res?.forbidden) {
        toast.error("Akses ditolak.");
        return;
      }
      if (res?.ok === false) {
        toast.error(res.error);
        return;
      }
      toast.success(res?.message || "Perubahan pada kreator disimpan.");
      setDialogMode(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["social-admin-creators"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-verifications"] }),
        queryClient.invalidateQueries({ queryKey: ["social-admin-overview"] }),
      ]);
    } catch {
      toast.error("Gagal memproses aksi pada akun kreator.");
    } finally {
      setMutating(false);
    }
  }

  return (
    <div className="space-y-5">
      <SocialPageHeader
        title="Direktori Kreator, Centang Biru & Sanksi"
        description="Kelola profil sosial @handle, berikan atau cabut verifikasi Centang Biru langsung, jatuhkan sanksi sosial bertingkat, atau reset handle tiruan."
      />

      <SocialMigrationBanner pending={data?.migrationPending} />

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari @handle atau nama tampilan..."
            className="h-10 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-xs"
          />
        </div>

        <select
          aria-label="Filter kreator"
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
          className="h-10 rounded-xl border border-input bg-card px-3 text-xs font-medium"
        >
          <option value="all">Semua kreator</option>
          <option value="verified">Terverifikasi (Centang Biru / Emas / Resmi)</option>
          <option value="sanctioned">Sedang Kena Sanksi Aktif</option>
          <option value="review_flagged">Perlu Tinjau Ulang Ganti Nama/Handle</option>
        </select>
      </div>

      {query.isPending ? (
        <AdminLoading label="Memuat direktori kreator..." />
      ) : (
        <SocialTableRegion captionId={captionId}>
          <table className="w-full min-w-[880px] border-collapse text-left text-xs">
            <caption id={captionId} className="sr-only">
              Daftar kreator dan akun sosial Teras Ebrystore beserta status verifikasi dan sanksi
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Kreator &amp; Toko
                </th>
                <th scope="col" className="px-4 py-3">
                  Statistik
                </th>
                <th scope="col" className="px-4 py-3">
                  Verifikasi &amp; Lencana
                </th>
                <th scope="col" className="px-4 py-3">
                  Sanksi Aktif
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.items ?? []).map((item) => (
                <tr key={item.userId} className="hover:bg-muted/40">
                  <th scope="row" className="px-4 py-3 align-top font-normal">
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <span>{item.displayName}</span>
                      <SocialVerificationBadge
                        tier={item.verificationTier}
                        label={item.verificationLabel}
                        size="xs"
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      @{item.handle}
                      {item.store ? ` · Toko ${item.store.name}` : ""}
                    </p>
                  </th>
                  <td className="px-4 py-3 align-top tabular-nums text-muted-foreground">
                    <p>{item.followersCount} pengikut</p>
                    <p>{item.postsCount} kiriman aktif</p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    {item.verificationTier !== "none" ? (
                      <div className="space-y-1">
                        <SocialVerificationBadge
                          tier={item.verificationTier}
                          label={item.verificationLabel}
                          size="xs"
                          showLabel
                        />
                        <SocialCustomBadgeChips badges={item.customBadges} />
                      </div>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">Belum terverifikasi</span>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top">
                    {item.activeSanctions.length === 0 ? (
                      <span className="text-[11px] font-medium text-success">Bersih</span>
                    ) : (
                      <div className="space-y-1">
                        {item.activeSanctions.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-destructive/25 bg-destructive/8 px-2 py-1"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-destructive">
                                {SOCIAL_SANCTION_LABELS[s.sanctionType]}
                              </p>
                              <p className="text-[10.5px] text-muted-foreground">
                                {s.expiresAt
                                  ? `s.d. ${formatAdminDateTime(s.expiresAt)}`
                                  : "Permanen"}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setDialogMode({
                                  mode: "revoke_sanction",
                                  sanctionId: s.id,
                                  handle: item.handle,
                                  label: SOCIAL_SANCTION_LABELS[s.sanctionType],
                                })
                              }
                              className="shrink-0 rounded bg-card px-1.5 py-0.5 text-[10.5px] font-semibold text-foreground hover:bg-muted"
                            >
                              Cabut
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setGrantTier(
                            item.verificationTier === "none"
                              ? "verified_blue"
                              : item.verificationTier,
                          );
                          setGrantLabel(item.verificationLabel ?? "");
                          setGrantLock(item.verificationLockHandle);
                          setGrantBadges(item.customBadges);
                          setDialogMode({
                            mode: "verify",
                            userId: item.userId,
                            handle: item.handle,
                            currentTier: item.verificationTier,
                            currentLabel: item.verificationLabel ?? "",
                            currentLock: item.verificationLockHandle,
                            currentBadges: item.customBadges,
                          });
                        }}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-info/30 bg-info/10 px-2.5 text-[11px] font-semibold text-info hover:bg-info/15"
                      >
                        <BadgeCheck
                          className="size-3.5 fill-info text-info-foreground"
                          aria-hidden="true"
                        />
                        <span>Centang Biru</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDialogMode({
                            mode: "sanction",
                            userId: item.userId,
                            handle: item.handle,
                          })
                        }
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/15"
                      >
                        <Gavel className="size-3" aria-hidden="true" /> Sanksi
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setReplacementHandle(`user_${item.userId.slice(0, 6)}`);
                          setDialogMode({
                            mode: "reset_handle",
                            userId: item.userId,
                            handle: item.handle,
                          });
                        }}
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-semibold hover:bg-muted"
                      >
                        <AtSign className="size-3" aria-hidden="true" /> Reset Handle
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {(data?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    Tidak ada profil kreator yang cocok.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      )}

      <SocialConfirmDialog
        open={Boolean(dialogMode)}
        onOpenChange={(v) => {
          if (!v) setDialogMode(null);
        }}
        title={
          dialogMode?.mode === "verify"
            ? `Atur Centang Biru & Lencana @${dialogMode.handle}`
            : dialogMode?.mode === "sanction"
              ? `Terbitkan Sanksi Sosial untuk @${dialogMode.handle}`
              : dialogMode?.mode === "revoke_sanction"
                ? `Cabut sanksi "${dialogMode.label}" untuk @${dialogMode.handle}?`
                : `Paksa ganti handle @${dialogMode?.handle ?? ""}?`
        }
        description={
          dialogMode?.mode === "verify"
            ? "Berikan Centang Biru / Centang Emas / Resmi Ebrystore langsung atau cabut verifikasi akun ini."
            : dialogMode?.mode === "sanction"
              ? "Sanksi sosial hanya membatasi fitur Teras & Klip tanpa memutus pesanan marketplace yang berjalan."
              : "Tindakan ini dicatat penuh dalam Audit Log Super Admin."
        }
        confirmLabel={
          dialogMode?.mode === "verify"
            ? grantTier === "none"
              ? "Cabut Verifikasi"
              : "Simpan Verifikasi"
            : dialogMode?.mode === "sanction"
              ? "Terapkan Sanksi"
              : dialogMode?.mode === "revoke_sanction"
                ? "Cabut Sanksi"
                : "Ganti Handle"
        }
        destructive={
          dialogMode?.mode === "sanction" || (dialogMode?.mode === "verify" && grantTier === "none")
        }
        minReasonLength={dialogMode?.mode === "revoke_sanction" ? 4 : 6}
        pending={mutating}
        extraFields={
          dialogMode?.mode === "sanction" ? (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="cr-sanction-type" className="block font-semibold">
                    Jenis sanksi
                  </label>
                  <select
                    id="cr-sanction-type"
                    value={sanctionType}
                    onChange={(e) => setSanctionType(e.target.value as SocialSanctionType)}
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    {(Object.keys(SOCIAL_SANCTION_LABELS) as SocialSanctionType[]).map((k) => (
                      <option key={k} value={k}>
                        {SOCIAL_SANCTION_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cr-sanction-dur" className="block font-semibold">
                    Durasi
                  </label>
                  <select
                    id="cr-sanction-dur"
                    value={durationHours}
                    onChange={(e) => setDurationHours(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="24">24 jam</option>
                    <option value="72">3 hari</option>
                    <option value="168">7 hari</option>
                    <option value="720">30 hari</option>
                    <option value="permanent">Permanen</option>
                  </select>
                </div>
              </div>
              {sanctionType === "social_suspend" ? (
                <label className="flex items-center gap-2 text-xs text-destructive">
                  <input
                    type="checkbox"
                    checked={revokeVerifOnSuspend}
                    onChange={(e) => setRevokeVerifOnSuspend(e.target.checked)}
                  />
                  <span className="inline-flex items-center gap-1">
                    <ShieldOff className="size-3.5" aria-hidden="true" />
                    Cabut Centang Biru / lencana verifikasi secara otomatis
                  </span>
                </label>
              ) : null}
            </div>
          ) : dialogMode?.mode === "reset_handle" ? (
            <div className="rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <label htmlFor="cr-new-handle" className="block font-semibold">
                Handle pengganti (huruf kecil, angka, titik, garis bawah)
              </label>
              <input
                id="cr-new-handle"
                type="text"
                required
                minLength={3}
                maxLength={28}
                value={replacementHandle}
                onChange={(e) => setReplacementHandle(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs font-mono"
              />
            </div>
          ) : dialogMode?.mode === "verify" ? (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <div>
                <label htmlFor="cr-verif-tier" className="block font-semibold">
                  Tier Lencana
                </label>
                <select
                  id="cr-verif-tier"
                  value={grantTier}
                  onChange={(e) => setGrantTier(e.target.value as SocialVerificationTier)}
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                >
                  <option value="none">Tanpa Verifikasi (Cabut)</option>
                  <option value="verified_blue">Centang Biru - Akun Terverifikasi</option>
                  <option value="official_brand">Centang Emas - Brand Resmi</option>
                  <option value="ebrystore_official">Resmi Ebrystore (Platform/Support)</option>
                </select>
              </div>
              {grantTier !== "none" ? (
                <>
                  <div>
                    <label htmlFor="cr-verif-label" className="block font-semibold">
                      Label khusus (opsional)
                    </label>
                    <input
                      id="cr-verif-label"
                      type="text"
                      maxLength={60}
                      value={grantLabel}
                      onChange={(e) => setGrantLabel(e.target.value)}
                      placeholder="Contoh: Kreator Terverifikasi"
                      className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                    />
                  </div>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={grantLock}
                      onChange={(e) => setGrantLock(e.target.checked)}
                    />
                    <span>Kunci perubahan @handle (anti-peniruan)</span>
                  </label>
                </>
              ) : null}
              <div>
                <p className="font-semibold">Lencana Komunitas</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {(Object.keys(SOCIAL_CUSTOM_BADGE_META) as SocialCustomBadge[]).map((b) => (
                    <label
                      key={b}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1"
                    >
                      <input
                        type="checkbox"
                        checked={grantBadges.includes(b)}
                        onChange={() =>
                          setGrantBadges((prev) =>
                            prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b],
                          )
                        }
                      />
                      <span>{SOCIAL_CUSTOM_BADGE_META[b].label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ) : null
        }
        onConfirm={handleConfirm}
      />
    </div>
  );
}
