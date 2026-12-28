import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

type Group = {
  slug: string | null;
  name: string | null;
  total: number;
  paid_count: number;
  success: number;
  waiting: number;
  processing: number;
  attention: number;
  refunded: number;
  revenue: number;
  profit: number;
  missing: number;
  seconds: number | null;
};
type Latest = {
  invoice_number: string;
  game_slug: string;
  product_name: string;
  payment_status: string;
  fulfillment_status: string;
  wallet_refund_state: string | null;
  created_at: string;
};
export const getLiveMetrics = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        hours: z.union([z.literal(1), z.literal(24), z.literal(168)]),
        provider: z.enum(["all", "nata_member_balance", "nata_shopeepay_qris"]),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { requireNataPermission } = await import("./auth.server");
    await requireNataPermission("orders");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await (supabaseAdmin as any).rpc("nata_live_metrics", data);
    if (result.error) throw new Error("Gagal memuat transaksi.");
    return result.data as { groups: Group[]; latest: Latest[] };
  });
