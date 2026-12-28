import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { enqueueNataDispatch, scheduleNataScan } from "../job-queue.server";
import { getRedisCacheClient } from "../redis.server";
import { nataPollMs } from "./payment-poll";
import {
  checkAndSettleNataMemberTopupQris,
  checkAndSettleNataOrderQris,
  loadNataCandidates,
} from "./qris.server";

export async function scanNataPayments() {
  const redis = getRedisCacheClient();
  if (
    redis?.status === "ready" &&
    (await redis.set("nata:qris:scan", "1", "PX", 1800, "NX").catch(() => undefined)) === null
  ) {
    return { skipped: true };
  }
  const now = new Date().toISOString();
  const db = supabaseAdmin as any;
  const [orders, topups] = await Promise.all([
    db
      .from("nata_orders")
      .select("id,qr_reservation_id,created_at,payable_amount_idr")
      .eq("payment_status", "waiting_payment")
      .eq("payment_provider", "nata_shopeepay_qris")
      .not("qr_reservation_id", "is", null)
      .gt("expired_at", now)
      .order("created_at", { ascending: false })
      .limit(100),
    db
      .from("nata_member_topups")
      .select("id,created_at,payable_amount_idr")
      .eq("status", "pending")
      .gt("expires_at", now)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (orders.error || topups.error) throw new Error("NATA_SCAN_READ_FAILED");
  const rows = [...orders.data, ...topups.data];
  if (!rows.length) return { active: 0 };
  const times = rows.map((row) => Date.parse(row.created_at));
  const delay = nataPollMs(Date.now() - Math.max(...times));
  if (!(await scheduleNataScan(delay))) throw new Error("NATA_SCAN_SCHEDULE_FAILED");
  const amounts = await loadNataCandidates(Math.min(...times));
  if (!amounts) return { active: rows.length, fallback: true };
  if (redis?.status === "ready") {
    const hints = redis.pipeline();
    for (const row of rows) {
      if (!amounts.has(Number(row.payable_amount_idr))) {
        const key = row.qr_reservation_id ? `order:${row.qr_reservation_id}` : `topup:${row.id}`;
        hints.set(`nata:qris:absent:${key}`, "1", "PX", Math.min(delay + 800, 5_000));
      }
    }
    if (hints.length) await hints.exec().catch(() => {});
  }
  let paid = 0;
  for (const row of rows) {
    const payableAmountIdr = Number(row.payable_amount_idr);
    if (!amounts.has(payableAmountIdr)) continue;
    const params = { payableAmountIdr, createdAtIso: row.created_at };
    if (row.qr_reservation_id) {
      const result = await checkAndSettleNataOrderQris({
        ...params,
        orderId: row.id,
        reservationId: row.qr_reservation_id,
      });
      if (result.paid) {
        paid++;
        if (!(await enqueueNataDispatch(row.id))) throw new Error("NATA_DISPATCH_ENQUEUE_FAILED");
      }
    } else if ((await checkAndSettleNataMemberTopupQris({ ...params, topupId: row.id })).paid) {
      paid++;
    }
  }
  return { active: rows.length, paid };
}
