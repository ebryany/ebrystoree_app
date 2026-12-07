import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toSafeUiErrorMessage } from "./utils";

const authz = () => import("./authz.server");

type Ctx = { supabase: any; userId: string };

export const SCHEDULED_JOBS = [
  {
    name: "expire_orders",
    label: "Kedaluwarsa pesanan",
    schedule: "Setiap 10 menit",
    description:
      "Membatalkan pesanan yang melewati batas waktu bayar, menandai pembayaran kedaluwarsa, dan memberi tahu pelanggan.",
  },
  {
    name: "expire_topups",
    label: "Kedaluwarsa isi saldo",
    schedule: "Setiap 10 menit",
    description:
      "Menandai permintaan isi saldo yang melewati batas waktu bayar tanpa bukti transfer sebagai kedaluwarsa.",
  },
  {
    name: "flag_overdue_tasks",
    label: "Tugas melewati tenggat",
    schedule: "Setiap jam (menit ke-5)",
    description: "Menaikkan prioritas tugas operasional yang telat menjadi mendesak dan mengirim notifikasi.",
  },
  {
    name: "check_sla_breach",
    label: "Pemantauan SLA pengerjaan",
    schedule: "Setiap 30 menit",
    description: "Membuat tugas eskalasi ketika tenggat pengerjaan operator terlewat.",
  },
  {
    name: "service_lifecycle",
    label: "Siklus escrow jasa marketplace",
    schedule: "Setiap 15 menit",
    description:
      "Refund otomatis jika seller tidak merespons kebutuhan, rilis otomatis hasil jasa setelah masa tinjau, serta pengingat tenggat pengerjaan dan revisi.",
  },
  {
    name: "auto_confirm_digital_receipts",
    label: "Konfirmasi otomatis produk digital",
    schedule: "Setiap 30 menit",
    description:
      "Mengonfirmasi penerimaan dan melepas dana seller untuk pesanan digital siap akses yang melewati batas waktu tinjau tanpa refund aktif.",
  },
] as const;

export type ScheduledJobName = (typeof SCHEDULED_JOBS)[number]["name"];

const RPC_BY_NAME: Record<string, string> = {
  expire_orders: "job_expire_orders",
  expire_topups: "job_expire_topups",
  flag_overdue_tasks: "job_flag_overdue_tasks",
  check_sla_breach: "job_check_sla_breach",
  service_lifecycle: "job_service_lifecycle",
  auto_confirm_digital_receipts: "job_auto_confirm_digital_receipts",
};

async function guard<T>(
  context: Ctx,
  permission: string,
  run: () => Promise<T>,
): Promise<T | { forbidden: true; permission: string }> {
  const helpers = await authz();
  try {
    await helpers.assertPermission(context, permission);
  } catch {
    return { forbidden: true as const, permission };
  }
  return run();
}

export const listJobRuns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    guard(context as Ctx, "audit_logs.view", async () => {
      const { data, error } = await context.supabase
        .from("scheduled_job_runs")
        .select("id, job_name, status, affected_count, detail, error_message, started_at, finished_at")
        .order("started_at", { ascending: false })
        .limit(50);
      if (error) return { error: toSafeUiErrorMessage(error, "Gagal memuat riwayat job."), items: [] as any[] };
      return { items: (data ?? []) as any[] };
    }),
  );

export const runJobNow = createServerFn({ method: "POST" })
  .validator((data) =>
    z
      .object({
        job: z.enum([
          "expire_orders",
          "expire_topups",
          "flag_overdue_tasks",
          "check_sla_breach",
          "service_lifecycle",
          "auto_confirm_digital_receipts",
        ]),
      })
      .parse(data),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ context, data }) =>
    guard(context as Ctx, "settings.manage", async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: result, error } = await supabaseAdmin.rpc(RPC_BY_NAME[data.job] as any);
      if (error) return { error: toSafeUiErrorMessage(error, "Gagal menjalankan job terjadwal.") };
      try {
        await context.supabase.rpc("write_audit_log", {
          _action: "job.run_manual",
          _entity_type: "scheduled_job",
          _after: result as any,
          _reason: `Menjalankan job ${data.job} secara manual`,
        });
      } catch {
        /* audit tidak boleh memblokir eksekusi job */
      }
      return { result };
    }),
  );