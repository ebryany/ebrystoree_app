import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Lightbulb,
  MessageSquarePlus,
  Send,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminLoading } from "@/components/admin/admin-ui";
import {
  StudioEmptyState,
  StudioSchemaBanner,
  StudioStatStrip,
  StudioStatusBadge,
} from "@/components/studio/studio-ui";
import {
  createPromoCommentRecord,
  handlePromoCommentAction,
  listPromoInboxComments,
} from "@/lib/promo-distribution.functions";
import {
  PROMO_COMMENT_STATUS_LABELS,
  PROMO_COMMENT_TAG_LABELS,
  formatWibDateTime,
  type PromoCommentTag,
} from "@/lib/promo-studio.shared";

export const Route = createFileRoute("/see/_dashboard/studio/inbox")({
  component: StudioInboxPage,
});

const QUICK_REPLIES = [
  "Halo! Detail lengkap dan harga terbaru ada di tautan bio Ebrystore ya.",
  "Pembayaran bisa langsung lewat QRIS atau Saldo Ebrystore dan akses otomatis aktif.",
  "Untuk tanya detail produk atau custom format, langsung kirim pesan lewat Chat Toko ya.",
];

function StudioInboxPage() {
  const qc = useQueryClient();
  const fetchInbox = useServerFn(listPromoInboxComments);
  const addCommentFn = useServerFn(createPromoCommentRecord);
  const handleFn = useServerFn(handlePromoCommentAction);

  const [tagFilter, setTagFilter] = useState<string>("all");
  const [replyTextMap, setReplyTextMap] = useState<Record<string, string>>({});
  const [platform, setPlatform] = useState<"teras" | "instagram" | "facebook_page" | "youtube" | "threads" | "tiktok">("instagram");
  const [authorHandle, setAuthorHandle] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [tag, setTag] = useState<PromoCommentTag>("pertanyaan");

  const inboxQ = useQuery({ queryKey: ["promo-inbox"], queryFn: () => fetchInbox({}) });

  const addMut = useMutation({
    mutationFn: () =>
      addCommentFn({ data: { platform, author_handle: authorHandle, body_text: bodyText, tag } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success("Komentar dicatat ke Inbox Terpadu.");
        setAuthorHandle("");
        setBodyText("");
        void qc.invalidateQueries({ queryKey: ["promo-inbox"] });
      }
    },
  });

  const actionMut = useMutation({
    mutationFn: (vars: {
      id: string;
      action: "reply" | "mark_done" | "hide_spam" | "escalate_cs" | "pin" | "to_idea";
      replyText?: string;
    }) => handleFn({ data: vars }),
    onSuccess: (r, vars) => {
      if (!r.ok) toast.error(r.error);
      else {
        toast.success(
          vars.action === "to_idea"
            ? "Pertanyaan dikirim anonim ke Bank Ide."
            : "Tindakan komentar tersimpan.",
        );
        void qc.invalidateQueries({ queryKey: ["promo-inbox"] });
        void qc.invalidateQueries({ queryKey: ["promo-studio-summary"] });
      }
    },
  });

  if (inboxQ.isPending) return <AdminLoading label="Memuat Inbox Komentar..." />;
  const res = inboxQ.data;
  if (!res || res.forbidden) return null;

  const filtered =
    tagFilter === "all" ? res.items : res.items.filter((c) => c.tag === tagFilter);

  return (
    <div className="space-y-6">
      <StudioSchemaBanner schemaReady={res.schemaReady} />

      <StudioStatStrip
        items={[
          { label: "Total komentar masuk", value: res.items.length },
          {
            label: "Belum ditangani",
            value: res.items.filter((c) => c.status === "baru" || c.status === "ditugaskan").length,
            tone: "warning",
          },
          {
            label: "Minat beli",
            value: res.items.filter((c) => c.tag === "minat_beli").length,
            tone: "primary",
          },
          {
            label: "Keluhan / Eskalasi CS",
            value: res.items.filter((c) => c.tag === "keluhan" || c.status === "eskalasi_cs").length,
            tone: "danger",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Catat Komentar / Sebutan Manual & Balasan Teras Terbaru */}
        <div className="space-y-4">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Catat Komentar / Sebutan Merek
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Kumpulkan pertanyaan penting dari komentar luar agar mudah dibalas dan diangkat jadi ide.
            </p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                addMut.mutate();
              }}
            >
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-foreground">Platform</label>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as typeof platform)}
                    className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2 text-xs"
                  >
                    <option value="teras">Teras</option>
                    <option value="instagram">Instagram</option>
                    <option value="tiktok">TikTok</option>
                    <option value="youtube">YouTube</option>
                    <option value="facebook_page">Facebook</option>
                    <option value="threads">Threads</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-foreground">Tag</label>
                  <select
                    value={tag}
                    onChange={(e) => setTag(e.target.value as PromoCommentTag)}
                    className="mt-1 h-10 w-full rounded-md border border-border bg-background px-2 text-xs"
                  >
                    {Object.entries(PROMO_COMMENT_TAG_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Handle komentator</label>
                <Input
                  value={authorHandle}
                  onChange={(e) => setAuthorHandle(e.target.value)}
                  placeholder="@nama_akun"
                  required
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-foreground">Isi komentar (teks polos)</label>
                <Textarea
                  rows={3}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  required
                  className="mt-1 text-xs"
                />
              </div>
              <Button type="submit" disabled={addMut.isPending} className="w-full">
                <MessageSquarePlus className="mr-1.5 size-4" aria-hidden="true" />
                Simpan ke Inbox
              </Button>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold text-foreground">
              Balasan Terbaru di Teras
            </h2>
            {res.recentTerasReplies.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">Belum ada balasan Teras terbaru.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {res.recentTerasReplies.slice(0, 5).map((r) => (
                  <li key={r.id} className="rounded-lg border border-border bg-background p-2.5">
                    <p className="line-clamp-2 text-foreground">{r.body}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {formatWibDateTime(r.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Antrean Inbox Komentar */}
        <section className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap gap-1.5">
            {(["all", "minat_beli", "pertanyaan", "keluhan", "sebutan", "spam"] as const).map((t) => (
              <Button
                key={t}
                type="button"
                size="sm"
                variant={tagFilter === t ? "default" : "outline"}
                onClick={() => setTagFilter(t)}
              >
                {t === "all" ? "Semua" : PROMO_COMMENT_TAG_LABELS[t]}
              </Button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <StudioEmptyState
              title="Inbox komentar bersih"
              description="Semua komentar dan pertanyaan pada filter ini sudah tertangani."
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((c) => (
                <article key={c.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{c.author_handle}</span>
                      <StudioStatusBadge label={c.platform} tone="neutral" />
                      <StudioStatusBadge
                        label={PROMO_COMMENT_TAG_LABELS[c.tag]}
                        tone={
                          c.tag === "minat_beli"
                            ? "primary"
                            : c.tag === "keluhan" || c.tag === "spam"
                              ? "danger"
                              : "neutral"
                        }
                      />
                      <StudioStatusBadge label={PROMO_COMMENT_STATUS_LABELS[c.status]} tone="neutral" />
                    </div>
                    <span className="text-xs text-muted-foreground">{formatWibDateTime(c.created_at)}</span>
                  </div>

                  {/* Render plain text murni */}
                  <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{c.body_text}</p>

                  {c.tag === "keluhan" ? (
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-destructive">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Keluhan wajib ditinjau manusia dan tidak boleh memakai balasan otomatis.</span>
                    </div>
                  ) : null}

                  {c.reply_sent_text ? (
                    <div className="mt-2.5 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                      <span className="font-semibold text-foreground">Balasan terkirim: </span>
                      <span className="text-muted-foreground">{c.reply_sent_text}</span>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {c.tag !== "keluhan" ? (
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_REPLIES.map((qr, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                setReplyTextMap((prev) => ({ ...prev, [c.id]: qr }))
                              }
                              className="rounded border border-border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              Template #{idx + 1}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <div className="flex gap-2">
                        <Input
                          value={replyTextMap[c.id] ?? ""}
                          onChange={(e) =>
                            setReplyTextMap((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          placeholder="Tulis balasan manusia..."
                          className="h-9 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={!(replyTextMap[c.id]?.trim()) || actionMut.isPending}
                          onClick={() =>
                            actionMut.mutate({
                              id: c.id,
                              action: "reply",
                              replyText: replyTextMap[c.id],
                            })
                          }
                        >
                          <Send className="mr-1 size-3.5" aria-hidden="true" />
                          Balas
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => actionMut.mutate({ id: c.id, action: "to_idea" })}
                    >
                      <Lightbulb className="mr-1 size-3.5" aria-hidden="true" />
                      Jadikan Ide
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => actionMut.mutate({ id: c.id, action: "escalate_cs" })}
                    >
                      Eskalasi CS
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => actionMut.mutate({ id: c.id, action: "hide_spam" })}
                    >
                      <EyeOff className="mr-1 size-3.5" aria-hidden="true" />
                      Spam
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => actionMut.mutate({ id: c.id, action: "mark_done" })}
                    >
                      <CheckCircle2 className="mr-1 size-3.5" aria-hidden="true" />
                      Selesai
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
