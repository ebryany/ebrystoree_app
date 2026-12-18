/**
 * Helper server-only untuk top-up saldo: settle lewat RPC service-role.
 * Dipakai checkCreditTopup (server fn) dan webhook provider (SumoPod / SennPayy).
 * RPC-nya sendiri idempoten; aman dipanggil dari dua jalur.
 */

export async function settleCreditTopup(
  topupId: string,
  providerRef: string,
  paidAmount: number,
  provider: "shopeepay_qris" | "sumopod" | "sennpayy" | "digitalpedia" = "sumopod",
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("settle_credit_topup", {
    _topup_id: topupId,
    _provider: provider,
    _provider_ref: providerRef,
    _paid_amount: paidAmount,
  });
  if (error) {
    console.error("[topup] settle gagal:", error.message);
    return { ok: false as const, error: error.message };
  }
  try {
    const { enqueueEmailDispatchJob, enqueueWaDispatchJob } = await import("./job-queue.server");
    const [emailQueued, waQueued] = await Promise.all([
      enqueueEmailDispatchJob({ kind: "dispatch", limit: 5 }),
      enqueueWaDispatchJob({ kind: "orders", limit: 5 }),
    ]);
    if (!emailQueued) {
      void import("./email-dispatch.server")
        .then(({ dispatchEmails }) => dispatchEmails(5))
        .catch((err) =>
          console.error(
            "[topup] email dispatch error:",
            err instanceof Error ? err.message : String(err),
          ),
        );
    }
    if (!waQueued) {
      void import("./wa-dispatch.server")
        .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
        .catch(() => { });
    }
  } catch (err) {
    console.error("[topup] queue dispatch error:", err instanceof Error ? err.message : String(err));
  }
  return { ok: true as const, result: data };
}
