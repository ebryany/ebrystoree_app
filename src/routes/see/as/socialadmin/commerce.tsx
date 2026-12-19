import { useId, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Ban,
  ExternalLink,
  Gift,
  Megaphone,
  MessageSquareOff,
  ShieldAlert,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminLoading } from "@/components/admin/admin-ui";
import {
  formatAdminDateTime,
  SocialConfirmDialog,
  SocialPageHeader,
  SocialTableRegion,
} from "@/components/social-admin/social-admin-primitives";
import { SocialVerificationBadge } from "@/components/threads/social-verification-badge";
import {
  listSocialCommerceAuditAdmin,
  manageSocialModerationRuleAdmin,
  moderateSocialPostAdmin,
} from "@/lib/social-admin.functions";
import { cn, safeExternalHref } from "@/lib/utils";

export const Route = createFileRoute("/see/as/socialadmin/commerce")({
  component: SocialAdminCommercePage,
});

function SocialAdminCommercePage() {
  const queryClient = useQueryClient();
  const listFn = useServerFn(listSocialCommerceAuditAdmin);
  const moderatePostFn = useServerFn(moderateSocialPostAdmin);
  const manageRuleFn = useServerFn(manageSocialModerationRuleAdmin);

  const freebieCaptionId = useId();
  const autoDmCaptionId = useId();
  const commerceCaptionId = useId();

  const [tab, setTab] = useState<"freebies" | "autodm" | "commerce">("freebies");
  const [confirmState, setConfirmState] = useState<
    | null
    | { kind: "revoke_freebie"; postId: string; title: string }
    | { kind: "block_domain"; domain: string }
    | { kind: "disable_autodm"; postId: string; keyword: string }
  >(null);
  const [mutating, setMutating] = useState(false);

  const query = useQuery({
    queryKey: ["social-admin-commerce"],
    queryFn: () => listFn({}),
    staleTime: 20_000,
  });

  const data =
    query.data && !("forbidden" in query.data && query.data.forbidden) && "freebies" in query.data
      ? query.data
      : null;

  async function handleConfirm(reason: string) {
    if (!confirmState) return;
    setMutating(true);
    try {
      let res: any;
      if (confirmState.kind === "revoke_freebie") {
        res = await moderatePostFn({
          data: { postId: confirmState.postId, action: "revoke_freebie", reason },
        });
      } else if (confirmState.kind === "disable_autodm") {
        res = await moderatePostFn({
          data: { postId: confirmState.postId, action: "disable_autodm", reason },
        });
      } else {
        res = await manageRuleFn({
          data: {
            mode: "add",
            ruleType: "blocked_domain",
            pattern: confirmState.domain,
            action: "block",
            note: reason,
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
      toast.success(res?.message || "Tindakan keamanan commerce berhasil diterapkan.");
      setConfirmState(null);
      await queryClient.invalidateQueries({ queryKey: ["social-admin-commerce"] });
    } catch {
      toast.error("Gagal menjalankan tindakan.");
    } finally {
      setMutating(false);
    }
  }

  return (
    <div className="space-y-5">
      <SocialPageHeader
        title="Pengawasan Auto-DM, Freebie & Social-Commerce"
        description="Inspeksi seluruh tautan eksternal Freebie anti-phishing, awasi kampanye Auto-DM (termasuk deteksi non-seller), dan pantau kiriman berproduk."
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab("freebies")}
          className={cn(
            "inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 text-xs font-semibold",
            tab === "freebies"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          <Gift className="size-3.5" aria-hidden="true" />
          <span>Audit Freebie URL ({data?.freebies.length ?? 0})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("autodm")}
          className={cn(
            "inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 text-xs font-semibold",
            tab === "autodm"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          <Megaphone className="size-3.5" aria-hidden="true" />
          <span>Kampanye Auto-DM ({data?.autoDmCampaigns.length ?? 0})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("commerce")}
          className={cn(
            "inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 text-xs font-semibold",
            tab === "commerce"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          <span>Top Kiriman Produk/Jasa ({data?.topCommercePosts.length ?? 0})</span>
        </button>
      </div>

      {query.isPending ? (
        <AdminLoading label="Memuat audit social-commerce..." />
      ) : tab === "freebies" ? (
        <SocialTableRegion captionId={freebieCaptionId}>
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <caption id={freebieCaptionId} className="sr-only">
              Audit seluruh tautan eksternal Freebie Lead Magnet di Teras
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Kreator
                </th>
                <th scope="col" className="px-4 py-3">
                  Judul &amp; Tautan Tujuan
                </th>
                <th scope="col" className="px-4 py-3">
                  Domain &amp; Status
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.freebies ?? []).map((item) => (
                <tr key={item.postId} className="hover:bg-muted/40">
                  <th scope="row" className="px-4 py-3 align-top font-normal">
                    <div className="flex items-center gap-1 font-semibold text-foreground">
                      <span>@{item.author?.handle ?? "-"}</span>
                      <SocialVerificationBadge tier={item.author?.verificationTier} size="xs" />
                    </div>
                    <p className="mt-0.5 tabular-nums text-[11px] text-muted-foreground">
                      {formatAdminDateTime(item.createdAt)}
                    </p>
                  </th>
                  <td className="max-w-md px-4 py-3 align-top">
                    <p className="font-semibold text-foreground">{item.title}</p>
                    {safeExternalHref(item.url) ? (
                      <a
                        href={safeExternalHref(item.url)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 break-all font-mono text-[11px] text-primary hover:underline"
                      >
                        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                        <span>{item.url}</span>
                      </a>
                    ) : (
                      <span className="mt-0.5 block break-all font-mono text-[11px] text-muted-foreground">
                        {item.url}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-mono text-[11px] font-semibold text-foreground">
                      {item.domain ?? "-"}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.isBlockedDomain ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 text-[10.5px] font-bold text-destructive">
                          <ShieldAlert className="size-3" aria-hidden="true" /> Domain Terblokir
                        </span>
                      ) : (
                        <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10.5px] font-semibold text-success">
                          Diizinkan
                        </span>
                      )}
                      {item.postDeleted ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-muted-foreground">
                          Post terhapus
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            kind: "revoke_freebie",
                            postId: item.postId,
                            title: item.title,
                          })
                        }
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/15"
                      >
                        Cabut Freebie
                      </button>
                      {item.domain && !item.isBlockedDomain ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({ kind: "block_domain", domain: item.domain! })
                          }
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background px-2.5 text-[11px] font-semibold hover:bg-muted"
                        >
                          <Ban className="size-3" aria-hidden="true" /> Blokir Domain
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
              {(data?.freebies.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada tautan Freebie yang dipublikasikan.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      ) : tab === "autodm" ? (
        <SocialTableRegion captionId={autoDmCaptionId}>
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <caption id={autoDmCaptionId} className="sr-only">
              Daftar kampanye Auto-DM aktif di Teras &amp; Klip
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Kreator &amp; Tujuan Inbox
                </th>
                <th scope="col" className="px-4 py-3">
                  Kata Kunci &amp; Pesan Otomatis
                </th>
                <th scope="col" className="px-4 py-3">
                  Terkirim
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.autoDmCampaigns ?? []).map((c) => (
                <tr key={c.postId} className="hover:bg-muted/40">
                  <th scope="row" className="px-4 py-3 align-top font-normal">
                    <div className="flex items-center gap-1 font-semibold text-foreground">
                      <span>@{c.author?.handle ?? "-"}</span>
                      <SocialVerificationBadge tier={c.author?.verificationTier} size="xs" />
                    </div>
                    {c.routesToPlatformInbox ? (
                      <p className="mt-1 inline-flex items-center gap-1 rounded bg-destructive/15 px-1.5 py-0.5 text-[10.5px] font-bold text-destructive">
                        <AlertTriangle className="size-3" aria-hidden="true" />
                        Non-seller (masuk Tim Ebrystore!)
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        Toko: {c.author?.store?.name ?? "Terkait produk"}
                      </p>
                    )}
                  </th>
                  <td className="max-w-md px-4 py-3 align-top">
                    <span className="inline-block rounded bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-bold text-primary">
                      {c.keyword}
                    </span>
                    <p className="mt-1 line-clamp-2 text-foreground/90">{c.message}</p>
                  </td>
                  <td className="px-4 py-3 align-top font-bold tabular-nums text-foreground">
                    {c.deliveredCount} DM
                  </td>
                  <td className="px-4 py-3 align-top text-right">
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          kind: "disable_autodm",
                          postId: c.postId,
                          keyword: c.keyword,
                        })
                      }
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/15"
                    >
                      <MessageSquareOff className="size-3" aria-hidden="true" /> Nonaktifkan
                    </button>
                  </td>
                </tr>
              ))}
              {(data?.autoDmCampaigns.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada kampanye Auto-DM aktif.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      ) : (
        <SocialTableRegion captionId={commerceCaptionId}>
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <caption id={commerceCaptionId} className="sr-only">
              Peringkat kiriman Teras &amp; Klip yang melampirkan produk atau jasa
            </caption>
            <thead className="sticky top-0 z-10 border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Kreator
                </th>
                <th scope="col" className="px-4 py-3">
                  Kiriman
                </th>
                <th scope="col" className="px-4 py-3">
                  Lampiran
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Performa
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.topCommercePosts ?? []).map((p) => (
                <tr key={p.postId} className="hover:bg-muted/40">
                  <th scope="row" className="px-4 py-3 font-normal">
                    <span className="font-semibold text-foreground">
                      @{p.author?.handle ?? "-"}
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      {formatAdminDateTime(p.createdAt)}
                    </p>
                  </th>
                  <td className="max-w-md px-4 py-3 text-foreground">
                    {p.body || "(Klip / Media)"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
                      {p.attachedKind === "product" ? "Produk Digital" : "Jasa"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                    {p.likesCount} suka · {p.repliesCount} balas · {p.autoDmCount} Auto-DM
                  </td>
                </tr>
              ))}
              {(data?.topCommercePosts.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                    Belum ada kiriman dengan lampiran produk atau jasa.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </SocialTableRegion>
      )}

      <SocialConfirmDialog
        open={Boolean(confirmState)}
        onOpenChange={(v) => {
          if (!v) setConfirmState(null);
        }}
        title={
          confirmState?.kind === "revoke_freebie"
            ? `Cabut tautan Freebie "${confirmState.title}"?`
            : confirmState?.kind === "disable_autodm"
              ? `Nonaktifkan Auto-DM "${confirmState.keyword}"?`
              : `Blokir domain "${confirmState?.kind === "block_domain" ? confirmState.domain : ""}"?`
        }
        description={
          confirmState?.kind === "block_domain"
            ? "Seluruh kreator di Teras tidak lagi dapat melampirkan tautan Freebie dari domain ini."
            : "Tindakan ini berlaku segera dan tercatat di Audit Log Super Admin."
        }
        confirmLabel="Konfirmasi Tindakan"
        destructive
        pending={mutating}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
