import { createFileRoute } from "@tanstack/react-router";
import { authorizeInternalCronRequest } from "@/lib/cron-auth.server";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Job rekonsiliasi otomatis NataGamestore (`POST /api/public/jobs/nata-reconcile`):
 * 1. Mengecek mutasi QRIS ShopeePay teman (port 3046) untuk tagihan waiting_payment
 *    meski pembeli menutup browser.
 * 2. Mengirim order lunas yang masih queued ke Digiflazz & mengecek status pending.
 * 3. Mengkedaluwarsakan order yang melewati batas waktu pembayaran.
 */
export const Route = createFileRoute("/api/public/jobs/nata-reconcile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeInternalCronRequest(request, process.env["JOBS_CRON_TOKEN"])) {
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const [{ supabaseAdmin }, qrisMod, dfzMod] = await Promise.all([
          import("@/integrations/supabase/client.server"),
          import("@/lib/natagamestore/qris.server"),
          import("@/lib/natagamestore/digiflazz.server"),
        ]);

        const sb = supabaseAdmin as any;
        const sinceIso = new Date(Date.now() - 4 * 3600_000).toISOString();

        const [{ data: waitingRows }, { data: pendingFulfillRows }, { data: pendingTopupRows }] =
          await Promise.all([
            sb
              .from("nata_orders")
              .select("id, qr_reservation_id, payable_amount_idr, created_at, expired_at")
              .eq("payment_status", "waiting_payment")
              .gte("created_at", sinceIso)
              .order("updated_at", { ascending: true })
              .limit(6),
            sb
              .from("nata_orders")
              .select("id, fulfillment_status")
              .eq("payment_status", "paid")
              .in("fulfillment_status", ["queued", "pending"])
              .gte("created_at", sinceIso)
              .order("updated_at", { ascending: true })
              .limit(8),
            sb
              .from("nata_member_topups")
              .select("id, payable_amount_idr, created_at, expires_at")
              .eq("status", "pending")
              .gte("created_at", sinceIso)
              .order("updated_at", { ascending: true })
              .limit(6)
              .then((r: any) => r)
              .catch(() => ({ data: [] })),
          ]);

        const stats = {
          qrisChecked: 0,
          qrisPaid: 0,
          expired: 0,
          fulfillPolled: 0,
          topupsChecked: 0,
          topupsPaid: 0,
          topupsExpired: 0,
        };

        for (const row of waitingRows ?? []) {
          if (!row.qr_reservation_id) continue;
          stats.qrisChecked += 1;
          const res = await qrisMod.checkAndSettleNataOrderQris({
            orderId: String(row.id),
            reservationId: String(row.qr_reservation_id),
            payableAmountIdr: Number(row.payable_amount_idr),
            createdAtIso: String(row.created_at),
          });
          if (res.paid) {
            stats.qrisPaid += 1;
            await dfzMod.dispatchNataOrderToDigiflazz(String(row.id));
          } else if (Date.parse(String(row.expired_at)) <= Date.now()) {
            await sb
              .from("nata_orders")
              .update({ payment_status: "expired", updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("payment_status", "waiting_payment");
            stats.expired += 1;
          }
        }

        for (const row of pendingTopupRows ?? []) {
          stats.topupsChecked += 1;
          const res = await qrisMod.checkAndSettleNataMemberTopupQris({
            topupId: String(row.id),
            payableAmountIdr: Number(row.payable_amount_idr),
            createdAtIso: String(row.created_at),
          });
          if (res.paid) {
            stats.topupsPaid += 1;
          } else if (Date.parse(String(row.expires_at)) <= Date.now()) {
            await sb
              .from("nata_member_topups")
              .update({ status: "expired", updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("status", "pending");
            stats.topupsExpired += 1;
          }
        }

        for (const row of pendingFulfillRows ?? []) {
          stats.fulfillPolled += 1;
          await dfzMod.pollNataPendingDigiflazzOrder(String(row.id));
        }

        return json({ ok: true, ...stats });
      },
    },
  },
});
