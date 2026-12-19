import { ShieldCheck, ShieldX } from "@/components/icons/lucide-compat";

import { AdminTableEmptyRow } from "@/components/admin/admin-ui";
import { DetailCard } from "@/components/admin/tx-ui";
import { Badge } from "@/components/ui/badge";
import type { DigiflazzWebhookRow } from "@/lib/digiflazz-admin.functions";
import {
  formatDateTimeId,
  ProviderStatusBadge,
  ResponsiveTableWrap,
} from "./shared";

interface WebhookLogTabProps {
  webhooks: DigiflazzWebhookRow[];
  hasWebhookSecret: boolean;
}

export function DigiflazzWebhookLogTab({
  webhooks,
  hasWebhookSecret,
}: WebhookLogTabProps) {
  return (
    <div className="space-y-4">
      <DetailCard
        title="Audit Webhook Digiflazz (HMAC-SHA1 Fail-Closed)"
        description="Menampilkan 60 callback terakhir yang masuk ke /api/public/suppliers/webhook/digiflazz beserta hasil verifikasi tanda tangan."
        actions={
          <Badge
            variant="outline"
            className={
              hasWebhookSecret
                ? "border-success/35 bg-success/10 text-success"
                : "border-warning/40 bg-warning/15 text-warning-foreground dark:text-warning"
            }
          >
            {hasWebhookSecret ? "Secret Terpasang" : "Secret Belum Diisi (503 Fail-Closed)"}
          </Badge>
        }
      >
        <ResponsiveTableWrap label="Tabel log webhook Digiflazz">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3">Waktu Terima</th>
                <th scope="col" className="px-3 py-3">Event & Ref ID</th>
                <th scope="col" className="px-3 py-3">Verifikasi HMAC</th>
                <th scope="col" className="px-3 py-3">Status Provider</th>
                <th scope="col" className="px-4 py-3">Pemrosesan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {webhooks.length === 0 ? (
                <AdminTableEmptyRow
                  colSpan={5}
                  message="Belum ada callback webhook yang diterima. Uji dengan preset 087800001233 di Tab Sandbox Tester."
                />
              ) : (
                webhooks.map((w) => (
                  <tr key={w.id} className="hover:bg-muted/25">
                    <td className="px-4 py-3 align-top text-xs text-muted-foreground">
                      {formatDateTimeId(w.received_at)}
                    </td>
                    <td className="px-3 py-3 align-top text-xs">
                      <span className="font-mono font-semibold text-foreground">
                        {w.event_type}
                      </span>
                      <p className="mt-0.5 font-mono text-muted-foreground">
                        {w.ref_id ?? "Tanpa ref_id"}
                      </p>
                    </td>
                    <td className="px-3 py-3 align-top">
                      {w.signature_valid ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                          <ShieldCheck className="size-3.5" aria-hidden="true" />
                          Valid
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                          <ShieldX className="size-3.5" aria-hidden="true" />
                          Ditolak (401)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <ProviderStatusBadge status={w.provider_status} />
                        {w.provider_rc ? (
                          <code className="font-mono text-xs text-muted-foreground">
                            rc {w.provider_rc}
                          </code>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs">
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {w.processing_status}
                      </Badge>
                      {w.error_message ? (
                        <p className="mt-1 text-destructive">{w.error_message}</p>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ResponsiveTableWrap>
      </DetailCard>
    </div>
  );
}
