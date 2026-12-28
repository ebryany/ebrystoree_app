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
        const startedAt = Date.now();
        const snapshot = await sb.rpc("nata_queue_snapshot");
        const fallback = async () => {
          const sinceIso = new Date(Date.now() - 4 * 3600_000).toISOString();
          const lateWindowIso = new Date(Date.now() - 20 * 60_000).toISOString();
          const stuckDispatchBeforeIso = new Date(Date.now() - 2 * 60_000).toISOString();

          const [
            { data: waitingRows },
            { data: pendingFulfillRows },
            { data: stuckDispatchRows },
            { data: pendingTopupRows },
            { data: lateExpiredRows },
          ] = await Promise.all([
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
              .from("nata_orders")
              .select("id, digiflazz_ref_id")
              .eq("payment_status", "paid")
              .eq("fulfillment_status", "dispatching")
              .lt("updated_at", stuckDispatchBeforeIso)
              .limit(5),
            sb
              .from("nata_member_topups")
              .select("id, payable_amount_idr, created_at, expires_at")
              .eq("status", "pending")
              .gte("created_at", sinceIso)
              .order("updated_at", { ascending: true })
              .limit(6)
              .then((r: any) => r)
              .catch(() => ({ data: [] })),
            // Deteksi late-payment QRIS: order yang baru kedaluwarsa <=20 menit lalu tanpa mutasi
            sb
              .from("nata_orders")
              .select("id, qr_reservation_id, payable_amount_idr, created_at, expired_at")
              .eq("payment_status", "expired")
              .not("qr_reservation_id", "is", null)
              .is("payment_mutation_id", null)
              .gte("expired_at", lateWindowIso)
              .order("updated_at", { ascending: true })
              .limit(3)
              .then((r: any) => r)
              .catch(() => ({ data: [] })),
          ]);

          return {
            waitingRows,
            pendingFulfillRows,
            stuckDispatchRows,
            pendingTopupRows,
            lateExpiredRows,
          };
        };
        if (snapshot.error) console.warn("NATA_QUEUE_RPC_FALLBACK", snapshot.error.code);
        const {
          waitingRows,
          pendingFulfillRows,
          stuckDispatchRows,
          pendingTopupRows,
          lateExpiredRows,
        } = snapshot.data ?? (await fallback());
        const stats = {
          qrisChecked: 0,
          qrisPaid: 0,
          expired: 0,
          lateRecovered: 0,
          fulfillPolled: 0,
          stuckRecovered: 0,
          topupsChecked: 0,
          topupsPaid: 0,
          topupsExpired: 0,
        };

        // Pulihkan order yang sempat macet di status `dispatching` (> 2 menit, misal akibat restart worker)
        for (const row of stuckDispatchRows ?? []) {
          const nextStatus = row.digiflazz_ref_id ? "pending" : "queued";
          await sb
            .from("nata_orders")
            .update({ fulfillment_status: nextStatus, updated_at: new Date().toISOString() })
            .eq("id", row.id)
            .eq("fulfillment_status", "dispatching");
          stats.stuckRecovered += 1;
          await dfzMod.pollNataPendingDigiflazzOrder(String(row.id), { bypassCooldown: true });
        }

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
          } else if (
            res.checked &&
            !res.error &&
            Date.parse(String(row.expired_at)) <= Date.now()
          ) {
            await sb
              .from("nata_orders")
              .update({ payment_status: "expired", updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("payment_status", "waiting_payment");
            stats.expired += 1;
          } else {
            // Anti-starvation: geser updated_at agar antrean >6 order tetap bergilir adil
            await sb
              .from("nata_orders")
              .update({ updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("payment_status", "waiting_payment");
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
          } else if (
            res.checked &&
            !res.error &&
            Date.parse(String(row.expires_at)) <= Date.now()
          ) {
            await sb
              .from("nata_member_topups")
              .update({ status: "expired", updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("status", "pending");
            stats.topupsExpired += 1;
          } else {
            // Anti-starvation: rotasi antrean top-up member pending
            await sb
              .from("nata_member_topups")
              .update({ updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("status", "pending");
          }
        }

        // Pemulihan late-payment QRIS (pembeli bayar beberapa menit setelah batas kedaluwarsa)
        for (const row of lateExpiredRows ?? []) {
          if (!row.qr_reservation_id) continue;
          const res = await qrisMod.checkAndSettleNataOrderQris({
            orderId: String(row.id),
            reservationId: String(row.qr_reservation_id),
            payableAmountIdr: Number(row.payable_amount_idr),
            createdAtIso: String(row.created_at),
          });
          if (res.paid) {
            stats.lateRecovered += 1;
            await dfzMod.dispatchNataOrderToDigiflazz(String(row.id));
          } else {
            await sb
              .from("nata_orders")
              .update({ updated_at: new Date().toISOString() })
              .eq("id", row.id)
              .eq("payment_status", "expired");
          }
        }

        for (const row of pendingFulfillRows ?? []) {
          stats.fulfillPolled += 1;
          await dfzMod.pollNataPendingDigiflazzOrder(String(row.id));
        }

        const totalWork =
          stats.qrisChecked +
          stats.lateRecovered +
          stats.fulfillPolled +
          stats.stuckRecovered +
          stats.topupsChecked;
        if (totalWork > 0) {
          const durationMs = Date.now() - startedAt;
          try {
            await sb.from("nata_reconcile_runs").insert({
              trigger_source: "cron",
              checked_qris: stats.qrisChecked + stats.topupsChecked,
              matched_qris: stats.qrisPaid + stats.topupsPaid,
              polled_digiflazz: stats.fulfillPolled + stats.stuckRecovered,
              completed_orders: stats.qrisPaid + stats.topupsPaid,
              failed_orders: 0,
              duration_ms: durationMs,
              summary: `Cron cek ${stats.qrisChecked} QRIS (${stats.qrisPaid} lunas), ${stats.topupsChecked} topup (${stats.topupsPaid} lunas), ${stats.fulfillPolled} Digiflazz, ${stats.stuckRecovered} pulih.`,
            });
          } catch {
            // Abaikan bila tabel log belum tersedia
          }
        }

        const watches = await import("@/lib/natagamestore/watch.server")
          .then(({ refreshNataWatches }) => refreshNataWatches())
          .catch(() => {
            console.warn("NATA_WATCH_REFRESH_FAILED");
            return null;
          });
        return json({ ok: true, ...stats, watches, snapshot: Boolean(snapshot.data) });
      },
    },
  },
});
