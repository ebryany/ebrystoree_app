import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { formatRupiah } from "@/lib/format";
import {
  finalizeAndPostPayrollToOpex,
  generateMonthlyPayrollRun,
  listStaffPayrollWorkspace,
  reviewEwaRequest,
  submitEwaRequest,
  syncOperatorCommissionsFromOrders,
} from "@/lib/staff/staff-erp.functions";
import { getCurrentJakartaPeriodMonth } from "@/lib/staff/staff.shared";

export function StaffPayrollView() {
  const queryClient = useQueryClient();
  const fetchFn = useServerFn(listStaffPayrollWorkspace);
  const syncCommFn = useServerFn(syncOperatorCommissionsFromOrders);
  const genRunFn = useServerFn(generateMonthlyPayrollRun);
  const finalizeFn = useServerFn(finalizeAndPostPayrollToOpex);
  const ewaFn = useServerFn(submitEwaRequest);
  const reviewEwaFn = useServerFn(reviewEwaRequest);

  const [periodMonth, setPeriodMonth] = useState(getCurrentJakartaPeriodMonth());
  const [ewaAmount, setEwaAmount] = useState("200000");
  const [ewaReason, setEwaReason] = useState("Kebutuhan mendesak sebelum gajian");

  const { data, isPending } = useQuery({
    queryKey: ["staff-payroll-workspace"],
    queryFn: () => fetchFn(),
    staleTime: 15_000,
  });

  const syncMut = useMutation({
    mutationFn: () => syncCommFn(),
    onSuccess: (res) => {
      if (res.ok) {
        toast.success(`Sinkronisasi komisi escrow selesai (${res.synced} order diperiksa).`);
        void queryClient.invalidateQueries({ queryKey: ["staff-payroll-workspace"] });
      }
    },
  });

  const genMut = useMutation({
    mutationFn: () => genRunFn({ data: { periodMonth } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Draf Payroll ${periodMonth} (PPh 21 TER + BPJS) siap ditinjau.`);
      void queryClient.invalidateQueries({ queryKey: ["staff-payroll-workspace"] });
    },
  });

  const finalizeMut = useMutation({
    mutationFn: (payrollRunId: string) => finalizeFn({ data: { payrollRunId } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Payroll lunas & otomatis terposting ke OPEX Scale Produk.");
      void queryClient.invalidateQueries({ queryKey: ["staff-payroll-workspace"] });
    },
  });

  const ewaMut = useMutation({
    mutationFn: () =>
      ewaFn({
        data: {
          amountIdr: Math.max(50_000, Number(ewaAmount) || 0),
          sourceType: "earned_wage",
          reason: ewaReason.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Pengajuan EbryFlex EWA berhasil dikirim.");
      void queryClient.invalidateQueries({ queryKey: ["staff-payroll-workspace"] });
    },
  });

  if (isPending || !data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  const nameByUser = new Map<string, string>(
    (data.staffList as Array<{ user_id: string; full_name: string }>).map((s) => [
      s.user_id,
      s.full_name,
    ]),
  );

  return (
    <div className="space-y-5">
      <div className="staff-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
            Payroll ID (PP 58/2023 PPh 21 TER + BPJS) · Komisi Escrow · EbryFlex EWA
          </p>
          <h1 className="font-display text-xl font-bold">Penggajian, Komisi &amp; Akses Upah Berjalan</h1>
        </div>
        {data.canManagePayroll ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs font-mono"
            />
            <button
              type="button"
              disabled={syncMut.isPending}
              onClick={() => syncMut.mutate()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--staff-border)] px-3.5 text-xs font-semibold hover:bg-[var(--staff-surface)]"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Sinkron Komisi Escrow</span>
            </button>
            <button
              type="button"
              disabled={genMut.isPending}
              onClick={() => genMut.mutate()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A]"
            >
              <Wallet className="size-3.5" aria-hidden="true" />
              <span>Hitung Payroll {periodMonth}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* EbryFlex Earned Wage Access + Summary */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="staff-card space-y-3 p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold">EbryFlex · Earned Wage Access</h2>
            <span className="rounded-full bg-[#C6F432]/25 px-2.5 py-0.5 text-[10.5px] font-bold text-[#2E4D00] dark:text-[#C6F432]">
              Plafon Aman Server
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3">
            <div>
              <p className="text-[10.5px] text-[var(--staff-ink-muted)]">Plafon Cair Awal</p>
              <p className="font-display text-lg font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                {formatRupiah(data.myEligibleEwaCapIdr)}
              </p>
            </div>
            <div className="border-l border-[var(--staff-border)] pl-3">
              <p className="text-[10.5px] text-[var(--staff-ink-muted)]">Komisi Accrued</p>
              <p className="font-display text-lg font-bold tabular-nums">
                {formatRupiah(data.myAccruedCommissionIdr)}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ewaMut.mutate();
            }}
            className="space-y-2"
          >
            <input
              type="number"
              min={50000}
              value={ewaAmount}
              onChange={(e) => setEwaAmount(e.target.value)}
              placeholder="Nominal pencairan awal (min Rp50.000)"
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs tabular-nums"
            />
            <input
              required
              value={ewaReason}
              onChange={(e) => setEwaReason(e.target.value)}
              placeholder="Catatan keperluan..."
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <button
              type="submit"
              disabled={ewaMut.isPending || data.myEligibleEwaCapIdr < 50_000}
              className="min-h-10 w-full rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A] disabled:opacity-45"
            >
              Ajukan Pencairan Awal EbryFlex
            </button>
          </form>

          {(data.ewaRequests as Array<{ id: string; user_id: string; amount_idr: number; status: string }>).length >
          0 ? (
            <div className="space-y-1.5 pt-2">
              {(data.ewaRequests as Array<{ id: string; user_id: string; amount_idr: number; status: string }>).map(
                (e) => (
                  <div
                    key={e.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 py-2 text-xs"
                  >
                    <span>
                      <strong>{nameByUser.get(e.user_id) ?? "Staf"}</strong> · {formatRupiah(e.amount_idr)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {e.status === "pending" && data.canManagePayroll ? (
                        <button
                          type="button"
                          onClick={async () => {
                            const r = await reviewEwaFn({
                              data: { ewaId: e.id, decision: "approved" },
                            });
                            if (!r.ok) toast.error(r.error);
                            else {
                              toast.success("EbryFlex disetujui.");
                              void queryClient.invalidateQueries({ queryKey: ["staff-payroll-workspace"] });
                            }
                          }}
                          className="rounded-full bg-[#C6F432] px-2.5 py-0.5 text-[10.5px] font-bold text-[#08090A]"
                        >
                          Setujui
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-[var(--staff-ink-muted)]">
                          {e.status}
                        </span>
                      )}
                    </div>
                  </div>
                ),
              )}
            </div>
          ) : null}
        </div>

        {/* Payroll Runs & Auto-Journal ke Scale Produk */}
        <div className="staff-card space-y-3 p-5 lg:col-span-7">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <ShieldCheck className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
            <span>Riwayat Run Payroll &amp; Auto-Journal Scale Produk</span>
          </h2>
          {(data.payrollRuns as Array<{
            id: string;
            period_month: string;
            status: string;
            employee_count: number;
            total_gross_idr: number;
            total_pph21_idr: number;
            total_bpjs_employer_idr: number;
            total_net_idr: number;
            opex_expense_id: string | null;
          }>).length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--staff-ink-muted)]">
              Belum ada run payroll. Klik &quot;Hitung Payroll&quot; untuk menghitung gaji + PPh 21 TER + BPJS otomatis.
            </p>
          ) : (
            <div className="space-y-2.5">
              {(data.payrollRuns as Array<{
                id: string;
                period_month: string;
                status: string;
                employee_count: number;
                total_gross_idr: number;
                total_pph21_idr: number;
                total_bpjs_employer_idr: number;
                total_net_idr: number;
                opex_expense_id: string | null;
              }>).map((run) => (
                <div
                  key={run.id}
                  className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-bold">
                        Periode {run.period_month} · {run.employee_count} Karyawan
                      </p>
                      <p className="mt-0.5 text-[11px] tabular-nums text-[var(--staff-ink-muted)]">
                        Bruto {formatRupiah(run.total_gross_idr)} · PPh21 TER {formatRupiah(run.total_pph21_idr)} ·
                        BPJS Perusahaan {formatRupiah(run.total_bpjs_employer_idr)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-base font-bold tabular-nums text-[#3B6300] dark:text-[#C6F432]">
                        Net {formatRupiah(run.total_net_idr)}
                      </p>
                      {run.status !== "paid" && data.canApprovePayroll ? (
                        <button
                          type="button"
                          disabled={finalizeMut.isPending}
                          onClick={() => finalizeMut.mutate(run.id)}
                          className="mt-1 inline-flex min-h-8 items-center gap-1 rounded-full bg-[#C6F432] px-3 text-[11px] font-bold text-[#08090A]"
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          <span>Finalisasi &amp; Post OPEX</span>
                        </button>
                      ) : (
                        <span className="inline-block rounded-full bg-foreground/10 px-2.5 py-0.5 text-[10.5px] font-semibold">
                          {run.status === "paid" ? "Lunas · Terposting Scale Produk" : run.status}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Slip Gaji Digital */}
      <div className="staff-card p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Slip Gaji Digital (Rincian PPh 21 TER &amp; BPJS)</h2>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--staff-border)] px-3 text-xs font-semibold hover:bg-[var(--staff-surface)]"
          >
            <Printer className="size-3.5" aria-hidden="true" />
            <span>Cetak / PDF</span>
          </button>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--staff-border)] text-[11px] text-[var(--staff-ink-muted)]">
              <tr>
                <th className="py-2 pr-3">Periode</th>
                <th className="py-2 pr-3">Karyawan</th>
                <th className="py-2 pr-3">TER</th>
                <th className="py-2 pr-3">Gaji+Tunj+Komisi</th>
                <th className="py-2 pr-3">PPh 21</th>
                <th className="py-2 pr-3">BPJS Karyawan</th>
                <th className="py-2 pr-3">Pot. EWA</th>
                <th className="py-2 text-right">Take-Home Pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--staff-border)] tabular-nums">
              {(data.payslips as Array<{
                id: string;
                period_month: string;
                user_id: string;
                ptkp_status: string;
                ter_category: string;
                ter_rate_bps: number;
                base_salary_idr: number;
                fixed_allowance_idr: number;
                commission_idr: number;
                pph21_idr: number;
                bpjs_kes_employee_idr: number;
                bpjs_tk_employee_idr: number;
                ewa_deduction_idr: number;
                net_pay_idr: number;
              }>).map((slip) => (
                <tr key={slip.id}>
                  <td className="py-2.5 pr-3 font-mono">{slip.period_month}</td>
                  <td className="py-2.5 pr-3 font-semibold">{nameByUser.get(slip.user_id) ?? "Staf"}</td>
                  <td className="py-2.5 pr-3 font-mono text-[11px]">
                    Kat.{slip.ter_category} ({(slip.ter_rate_bps / 100).toFixed(2)}%)
                  </td>
                  <td className="py-2.5 pr-3">
                    {formatRupiah(slip.base_salary_idr + slip.fixed_allowance_idr + slip.commission_idr)}
                  </td>
                  <td className="py-2.5 pr-3 text-destructive">-{formatRupiah(slip.pph21_idr)}</td>
                  <td className="py-2.5 pr-3">
                    -{formatRupiah(slip.bpjs_kes_employee_idr + slip.bpjs_tk_employee_idr)}
                  </td>
                  <td className="py-2.5 pr-3">-{formatRupiah(slip.ewa_deduction_idr)}</td>
                  <td className="py-2.5 text-right font-display font-bold text-[#3B6300] dark:text-[#C6F432]">
                    {formatRupiah(slip.net_pay_idr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
