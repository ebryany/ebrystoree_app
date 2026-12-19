import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Film, Pin, PinOff, RotateCcw, Search, Trash2 } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  formatAdminDateTime,
  SocialConfirmDialog,
  SocialMigrationBanner,
  SocialPageHeader,
  SocialTableRegion,
} from "@/components/social-admin/social-admin-primitives";
import { SocialVerificationBadge } from "@/components/threads/social-verification-badge";
import { listSocialPostsAdmin, moderateSocialPostAdmin } from "@/lib/social-admin.functions";

export const Route = createFileRoute("/see/as/socialadmin/konten")({
  component: SocialAdminContentPage,
});

function SocialAdminContentPage() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listSocialPostsAdmin);
  const moderateFn = useServerFn(moderateSocialPostAdmin);
  const captionId = useId();

  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"all" | "thread" | "reel" | "reply">("all");
  const [feature, setFeature] = useState<
    "all" | "pinned" | "commerce" | "autodm" | "freebie" | "poll"
  >("all");
  const [status, setStatus] = useState<"active" | "removed" | "all">("active");

  const [actionTarget, setActionTarget] = useState<{
    postId: string;
    action: "takedown" | "restore" | "pin" | "unpin";
    snippet: string;
  } | null>(null);
  const [isOfficialNotice, setIsOfficialNotice] = useState(true);
  const [pinHours, setPinHours] = useState("72");
  const [mutating, setMutating] = useState(false);

  const query = useQuery({
    queryKey: ["social-admin-posts", search, kind, feature, status],
    queryFn: () => listFn({ data: { search, kind, feature, status, limit: 40 } }),
    staleTime: 15_000,
  });

  const data =
    query.data && !("forbidden" in query.data && query.data.forbidden) && "items" in query.data
      ? query.data
      : null;

  async function handleConfirm(reason: string) {
    if (!actionTarget) return;
    setMutating(true);
    try {
      const res = await moderateFn({
        data: {
          postId: actionTarget.postId,
          action: actionTarget.action,
          reason,
          isOfficialNotice: actionTarget.action === "pin" ? isOfficialNotice : undefined,
          pinHours:
            actionTarget.action === "pin" && pinHours !== "permanent"
              ? Math.max(1, Number(pinHours) || 72)
              : null,
        },
      });
      if ("forbidden" in res && res.forbidden) {
        toast.error("Akses ditolak.");
        return;
      }
      if ("ok" in res && !res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("message" in res ? res.message : "Tindakan berhasil dijalankan.");
      setActionTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["social-admin-posts"] });
    } catch {
      toast.error("Gagal memproses tindakan konten.");
    } finally {
      setMutating(false);
    }
  }

  return (
    <div className="space-y-5">
      <SocialPageHeader
        title="Direktori Konten & Klip"
        description="Cari kiriman lintas Teras & Klip, sematkan pengumuman resmi di puncak feed, turunkan konten melanggar, atau pulihkan soft-delete."
      />

      <SocialMigrationBanner pending={data?.migrationPending} />

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari isi kiriman atau UUID..."
            className="h-10 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-xs"
          />
        </div>
        <select
          aria-label="Filter jenis kiriman"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          className="h-10 rounded-xl border border-input bg-card px-3 text-xs font-medium"
        >
          <option value="all">Semua jenis</option>
          <option value="thread">Utas utama</option>
          <option value="reel">Video Klip</option>
          <option value="reply">Balasan</option>
        </select>
        <select
          aria-label="Filter fitur kiriman"
          value={feature}
          onChange={(e) => setFeature(e.target.value as typeof feature)}
          className="h-10 rounded-xl border border-input bg-card px-3 text-xs font-medium"
        >
          <option value="all">Semua fitur</option>
          <option value="pinned">Disematkan (Pin)</option>
          <option value="commerce">Ada Produk/Jasa</option>
          <option value="autodm">Ada Auto-DM</option>
          <option value="freebie">Ada Freebie</option>
          <option value="poll">Ada Polling</option>
        </select>
        <select
          aria-label="Filter status tayang"
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
          className="h-10 rounded-xl border border-input bg-card px-3 text-xs font-medium"
        >
          <option value="active">Tayang aktif</option>
          <option value="removed">Dihapus / Diturunkan</option>
          <option value="all">Semua status</option>
        </select>
      </div>

      {query.isPending ? (
        <AdminLoading label="Memuat direktori konten..." />
      ) : (
        <SocialTableRegion captionId={captionId}>
          <table className="w-full min-w-[840px] border-collapse text-left text-xs">
            <caption id={captionId} className="sr-only">
              Daftar kiriman Teras dan video Klip untuk kurasi dan moderasi Super Admin
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Penulis
                </th>
                <th scope="col" className="px-4 py-3">
                  Kiriman
                </th>
                <th scope="col" className="px-4 py-3">
                  Metrik
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.items ?? []).map((post) => (
                <tr key={post.id} className="hover:bg-muted/40">
                  <th scope="row" className="px-4 py-3 align-top font-normal">
                    <div className="flex items-center gap-1 font-semibold text-foreground">
                      <span>@{post.author?.handle ?? "-"}</span>
                      <SocialVerificationBadge tier={post.author?.verificationTier} size="xs" />
                    </div>
                    <p className="mt-0.5 tabular-nums text-[11px] text-muted-foreground">
                      {formatAdminDateTime(post.createdAt)}
                    </p>
                  </th>
                  <td className="max-w-md px-4 py-3 align-top">
                    <p className="line-clamp-2 break-words text-foreground">
                      {post.body || "(Media tanpa teks)"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10.5px]">
                      {post.postKind === "reel" ? (
                        <span className="inline-flex items-center gap-1 rounded bg-info/15 px-1.5 py-0.5 font-semibold text-info">
                          <Film className="size-3" aria-hidden="true" /> Klip
                        </span>
                      ) : null}
                      {post.isPinned ? (
                        <span className="inline-flex items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 font-semibold text-primary">
                          <Pin className="size-3" aria-hidden="true" />
                          {post.isOfficialNotice ? "Pengumuman Resmi" : "Disematkan"}
                        </span>
                      ) : null}
                      {post.hasCommerce ? (
                        <span className="rounded bg-success/15 px-1.5 py-0.5 font-semibold text-success">
                          Produk/Jasa
                        </span>
                      ) : null}
                      {post.autoDmKeyword ? (
                        <span className="rounded bg-surface px-1.5 py-0.5 font-medium text-muted-foreground">
                          Auto-DM: {post.autoDmKeyword}
                        </span>
                      ) : null}
                      {post.hasFreebie ? (
                        <span className="rounded bg-warning/15 px-1.5 py-0.5 font-semibold text-warning-foreground dark:text-warning">
                          Freebie
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top tabular-nums text-muted-foreground">
                    <p>
                      {post.likesCount} suka · {post.repliesCount} balas
                    </p>
                    <p>
                      {post.repostsCount} repost · {post.viewsCount} tayang
                    </p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    {post.deletedAt ? (
                      <div>
                        <span className="rounded-full bg-destructive/15 px-2 py-0.5 font-semibold text-destructive">
                          Diturunkan
                        </span>
                        {post.moderationReason ? (
                          <p className="mt-1 max-w-[180px] truncate text-[11px] text-muted-foreground">
                            {post.moderationReason}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <span className="rounded-full bg-success/15 px-2 py-0.5 font-semibold text-success">
                        Aktif
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {!post.deletedAt && !post.isReply ? (
                        <button
                          type="button"
                          onClick={() =>
                            setActionTarget({
                              postId: post.id,
                              action: post.isPinned ? "unpin" : "pin",
                              snippet: post.body.slice(0, 80),
                            })
                          }
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-semibold hover:bg-muted"
                        >
                          {post.isPinned ? (
                            <>
                              <PinOff className="size-3" aria-hidden="true" /> Lepas Pin
                            </>
                          ) : (
                            <>
                              <Pin className="size-3 text-primary" aria-hidden="true" /> Sematkan
                            </>
                          )}
                        </button>
                      ) : null}

                      {post.deletedAt ? (
                        <button
                          type="button"
                          onClick={() =>
                            setActionTarget({
                              postId: post.id,
                              action: "restore",
                              snippet: post.body.slice(0, 80),
                            })
                          }
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 text-[11px] font-semibold text-primary hover:bg-primary/15"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" /> Pulihkan
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setActionTarget({
                              postId: post.id,
                              action: "takedown",
                              snippet: post.body.slice(0, 80),
                            })
                          }
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/15"
                        >
                          <Trash2 className="size-3" aria-hidden="true" /> Takedown
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {(data?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                    Tidak ada kiriman yang cocok dengan filter pencarian.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      )}

      <SocialConfirmDialog
        open={Boolean(actionTarget)}
        onOpenChange={(v) => {
          if (!v) setActionTarget(null);
        }}
        title={
          actionTarget?.action === "takedown"
            ? "Turunkan kiriman ini?"
            : actionTarget?.action === "restore"
              ? "Pulihkan kiriman ke feed Teras?"
              : actionTarget?.action === "pin"
                ? "Sematkan kiriman di puncak Teras?"
                : "Lepas sematan kiriman ini?"
        }
        description={actionTarget?.snippet || "Konfirmasi tindakan moderasi pada kiriman terpilih."}
        confirmLabel={
          actionTarget?.action === "takedown"
            ? "Ya, Turunkan"
            : actionTarget?.action === "restore"
              ? "Pulihkan Kiriman"
              : actionTarget?.action === "pin"
                ? "Sematkan Sekarang"
                : "Lepas Pin"
        }
        destructive={actionTarget?.action === "takedown"}
        pending={mutating}
        extraFields={
          actionTarget?.action === "pin" ? (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface/60 p-3 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isOfficialNotice}
                  onChange={(e) => setIsOfficialNotice(e.target.checked)}
                />
                <span>Tandai sebagai &quot;Pengumuman Resmi Ebrystore&quot;</span>
              </label>
              <div>
                <label htmlFor="pin-hours" className="block font-semibold">
                  Durasi sematan
                </label>
                <select
                  id="pin-hours"
                  value={pinHours}
                  onChange={(e) => setPinHours(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                >
                  <option value="24">24 jam</option>
                  <option value="72">3 hari</option>
                  <option value="168">7 hari</option>
                  <option value="permanent">Hingga dilepas manual</option>
                </select>
              </div>
            </div>
          ) : null
        }
        onConfirm={handleConfirm}
      />
    </div>
  );
}
