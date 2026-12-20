import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Laptop, ShieldOff, UserPlus, Users } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatRupiah } from "@/lib/format";
import {
  assignStaffAsset,
  executeStaffOffboarding,
  listStaffDirectoryWorkspace,
  upsertStaffProfile,
} from "@/lib/staff/staff-erp.functions";
import {
  STAFF_AVAILABILITY_META,
  STAFF_DEPARTMENT_LABELS,
  type PtkpStatus,
  type StaffAvailability,
  type StaffDepartment,
  type StaffEmploymentType,
} from "@/lib/staff/staff.shared";
import { cn } from "@/lib/utils";

export function StaffDirectoryView() {
  const queryClient = useQueryClient();
  const fetchDirFn = useServerFn(listStaffDirectoryWorkspace);
  const upsertFn = useServerFn(upsertStaffProfile);
  const assetFn = useServerFn(assignStaffAsset);
  const offboardFn = useServerFn(executeStaffOffboarding);

  const [userId, setUserId] = useState("");
  const [empCode, setEmpCode] = useState("EMP-001");
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState<StaffDepartment>("customer_support");
  const [jobTitle, setJobTitle] = useState("Customer Support Specialist");
  const [employmentType, setEmploymentType] = useState<StaffEmploymentType>("full_time");
  const [roleToGrant, setRoleToGrant] = useState<"operator" | "support" | "finance" | "admin">("support");
  const [ptkp, setPtkp] = useState<PtkpStatus>("TK/0");
  const [baseSalary, setBaseSalary] = useState("4500000");
  const [allowance, setAllowance] = useState("500000");
  const [commRate, setCommRate] = useState("1500");
  const [bankName, setBankName] = useState("BCA");
  const [bankAccount, setBankAccount] = useState("");

  // Asset form
  const [assetUserId, setAssetUserId] = useState("");
  const [assetCode, setAssetCode] = useState("AST-01");
  const [assetName, setAssetName] = useState("");

  // Offboarding modal state
  const [offboardTarget, setOffboardTarget] = useState<{ userId: string; fullName: string } | null>(null);
  const [offboardReason, setOffboardReason] = useState("Pengunduran diri / selesai masa kontrak");

  const { data, isPending } = useQuery({
    queryKey: ["staff-directory-workspace"],
    queryFn: () => fetchDirFn(),
    staleTime: 15_000,
  });

  const upsertMut = useMutation({
    mutationFn: () =>
      upsertFn({
        data: {
          userId,
          employeeCode: empCode.trim().toUpperCase(),
          fullName: fullName.trim(),
          department,
          jobTitle: jobTitle.trim(),
          employmentType,
          roleToGrant,
          ptkpStatus: ptkp,
          baseSalaryIdr: Math.max(0, Number(baseSalary) || 0),
          fixedAllowanceIdr: Math.max(0, Number(allowance) || 0),
          commissionRateBps: Math.max(0, Math.min(8000, Number(commRate) || 0)),
          bpjsKesActive: true,
          bpjsTkActive: true,
          bankName: bankName.trim() || undefined,
          bankAccountPlain: bankAccount.trim() || undefined,
          bankHolderName: fullName.trim() || undefined,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Data karyawan & akses RBAC berhasil disimpan.");
      setBankAccount("");
      void queryClient.invalidateQueries({ queryKey: ["staff-directory-workspace"] });
    },
  });

  const assetMut = useMutation({
    mutationFn: () =>
      assetFn({
        data: {
          userId: assetUserId,
          assetCode: assetCode.trim(),
          assetName: assetName.trim(),
          category: "device",
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Aset inventaris dicatat.");
      setAssetName("");
      void queryClient.invalidateQueries({ queryKey: ["staff-directory-workspace"] });
    },
  });

  const offboardMut = useMutation({
    mutationFn: () =>
      offboardFn({
        data: {
          targetUserId: offboardTarget!.userId,
          reason: offboardReason.trim(),
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(
        `Offboarding Kill-Switch selesai: ${res.summary.reassigned_tasks_count} tugas & ${res.summary.reassigned_tickets_count} tiket dialihkan.`,
      );
      setOffboardTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["staff-directory-workspace"] });
    },
  });

  if (isPending || !data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  return (
    <div className="space-y-5">
      <div className="staff-card p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
          People Core · Inventaris Aset · Offboarding Kill-Switch
        </p>
        <h1 className="font-display text-xl font-bold">Direktori Karyawan &amp; Manajemen SDM</h1>
      </div>

      {data.canManageHr ? (
        <div className="grid gap-5 lg:grid-cols-12">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              upsertMut.mutate();
            }}
            className="staff-card grid grid-cols-2 gap-2.5 p-5 lg:col-span-8"
          >
            <h2 className="col-span-2 flex items-center gap-2 font-display text-sm font-bold">
              <UserPlus className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>Onboarding / Perbarui Data Karyawan</span>
            </h2>
            <select
              required
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value);
                const found = (data.candidateUsers as Array<{ id: string; full_name: string | null }>).find(
                  (u) => u.id === e.target.value,
                );
                if (found?.full_name && !fullName) setFullName(found.full_name);
              }}
              className="col-span-2 min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            >
              <option value="">Pilih akun user terdaftar...</option>
              {(data.candidateUsers as Array<{ id: string; full_name: string | null }>).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name || "Pengguna"} ({u.id.slice(0, 8)})
                </option>
              ))}
            </select>
            <input
              required
              value={empCode}
              onChange={(e) => setEmpCode(e.target.value)}
              placeholder="Kode (EMP-001)"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 font-mono text-xs"
            />
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nama lengkap karyawan"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value as StaffDepartment)}
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
            >
              {Object.entries(STAFF_DEPARTMENT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input
              required
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Jabatan"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <select
              value={employmentType}
              onChange={(e) => setEmploymentType(e.target.value as StaffEmploymentType)}
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
            >
              <option value="full_time">Full-Time</option>
              <option value="part_time">Part-Time</option>
              <option value="freelance">Freelance / Operator</option>
              <option value="intern">Magang</option>
            </select>
            <select
              value={roleToGrant}
              onChange={(e) => setRoleToGrant(e.target.value as typeof roleToGrant)}
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
            >
              <option value="support">Role: Support (CS)</option>
              <option value="operator">Role: Operator</option>
              <option value="finance">Role: Finance</option>
              <option value="admin">Role: Admin / Lead</option>
            </select>
            <select
              value={ptkp}
              onChange={(e) => setPtkp(e.target.value as PtkpStatus)}
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
            >
              {(["TK/0", "TK/1", "TK/2", "TK/3", "K/0", "K/1", "K/2", "K/3"] as PtkpStatus[]).map(
                (p) => (
                  <option key={p} value={p}>
                    PTKP {p}
                  </option>
                ),
              )}
            </select>
            <input
              type="number"
              value={baseSalary}
              onChange={(e) => setBaseSalary(e.target.value)}
              placeholder="Gaji Pokok (Rp)"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <input
              type="number"
              value={allowance}
              onChange={(e) => setAllowance(e.target.value)}
              placeholder="Tunjangan Tetap (Rp)"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <input
              type="number"
              value={commRate}
              onChange={(e) => setCommRate(e.target.value)}
              placeholder="Komisi bps (1500 = 15%)"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Nama Bank"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <input
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
              placeholder="No. Rekening (dienkripsi AES-256-GCM)"
              className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <button
              type="submit"
              disabled={upsertMut.isPending}
              className="col-span-2 min-h-10 rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
            >
              Simpan Profil Karyawan &amp; Terapkan Role
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              assetMut.mutate();
            }}
            className="staff-card space-y-2.5 p-5 lg:col-span-4"
          >
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Laptop className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
              <span>Inventaris Aset Karyawan</span>
            </h2>
            <select
              required
              value={assetUserId}
              onChange={(e) => setAssetUserId(e.target.value)}
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 text-xs"
            >
              <option value="">Pilih karyawan...</option>
              {(data.staff as Array<{ user_id: string; full_name: string }>).map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {s.full_name}
                </option>
              ))}
            </select>
            <input
              required
              value={assetCode}
              onChange={(e) => setAssetCode(e.target.value)}
              placeholder="Kode aset (AST-01)"
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 font-mono text-xs"
            />
            <input
              required
              value={assetName}
              onChange={(e) => setAssetName(e.target.value)}
              placeholder="Nama aset / akun kerja (mis. MacBook Air / Akun WA CS)"
              className="min-h-9 w-full rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
            />
            <button
              type="submit"
              disabled={assetMut.isPending}
              className="min-h-9 w-full rounded-full bg-[#C6F432] text-xs font-semibold text-[#08090A]"
            >
              Catat Penyerahan Aset
            </button>
            <div className="max-h-40 space-y-1.5 overflow-y-auto pt-2">
              {(data.assets as Array<{ id: string; asset_code: string; asset_name: string; status: string }>).map(
                (a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-lg border border-[var(--staff-border)] bg-[var(--staff-surface)] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate font-semibold">
                      {a.asset_code} · {a.asset_name}
                    </span>
                    <span className="text-[var(--staff-ink-muted)]">{a.status}</span>
                  </div>
                ),
              )}
            </div>
          </form>
        </div>
      ) : null}

      {/* Tabel Direktori Karyawan */}
      <div className="staff-card p-5">
        <h2 className="flex items-center gap-2 font-display text-sm font-bold">
          <Users className="size-4 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
          <span>Daftar Karyawan ({data.staff.length})</span>
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--staff-border)] text-[11px] text-[var(--staff-ink-muted)]">
              <tr>
                <th className="py-2 pr-3">Kode &amp; Nama</th>
                <th className="py-2 pr-3">Divisi &amp; Jabatan</th>
                <th className="py-2 pr-3">Role &amp; PTKP</th>
                <th className="py-2 pr-3">Gaji Pokok</th>
                <th className="py-2 pr-3">Status</th>
                {data.canManageHr ? <th className="py-2 text-right">Aksi</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--staff-border)]">
              {(data.staff as Array<{
                user_id: string;
                employee_code: string;
                full_name: string;
                department: string;
                job_title: string;
                ptkp_status: string;
                base_salary_idr: number | null;
                status: string;
                availability_status: string;
                bank_account_masked: string | null;
                roles: string[];
              }>).map((s) => {
                const avail =
                  STAFF_AVAILABILITY_META[s.availability_status as StaffAvailability] ??
                  STAFF_AVAILABILITY_META.offline;
                return (
                  <tr key={s.user_id}>
                    <td className="py-3 pr-3">
                      <p className="font-bold">{s.full_name}</p>
                      <p className="font-mono text-[10.5px] text-[var(--staff-ink-muted)]">
                        {s.employee_code} {s.bank_account_masked ? `· ${s.bank_account_masked}` : ""}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <p className="font-semibold">{s.job_title}</p>
                      <p className="text-[11px] text-[var(--staff-ink-muted)]">
                        {STAFF_DEPARTMENT_LABELS[s.department as StaffDepartment] ?? s.department}
                      </p>
                    </td>
                    <td className="py-3 pr-3">
                      <p className="font-mono text-[11px]">{s.roles.join(", ") || "-"}</p>
                      <p className="text-[10.5px] text-[var(--staff-ink-muted)]">PTKP {s.ptkp_status}</p>
                    </td>
                    <td className="py-3 pr-3 font-mono font-semibold tabular-nums">
                      {s.base_salary_idr !== null ? formatRupiah(s.base_salary_idr) : "Terproteksi"}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold",
                          s.status === "offboarded"
                            ? "bg-destructive/15 text-destructive"
                            : avail.badgeClass,
                        )}
                      >
                        {s.status === "offboarded" ? "Offboarded" : avail.label}
                      </span>
                    </td>
                    {data.canManageHr ? (
                      <td className="py-3 text-right">
                        {s.status !== "offboarded" && !s.roles.includes("super_admin") ? (
                          <button
                            type="button"
                            onClick={() => setOffboardTarget({ userId: s.user_id, fullName: s.full_name })}
                            className="inline-flex min-h-8 items-center gap-1 rounded-full border border-destructive/40 px-3 text-[11px] font-semibold text-destructive hover:bg-destructive/10"
                          >
                            <ShieldOff className="size-3.5" aria-hidden="true" />
                            <span>Offboard 1-Klik</span>
                          </button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Offboarding 1-Klik Destructive Confirmation Dialog (AlertDialogCancel autoFocus) */}
      <AlertDialog open={Boolean(offboardTarget)} onOpenChange={(o) => !o && setOffboardTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" aria-hidden="true" />
              <span>Eksekusi Offboarding Kill-Switch?</span>
            </AlertDialogTitle>
            <AlertDialogDescription>
              Aksi ini akan langsung mencabut seluruh role staf milik{" "}
              <strong>{offboardTarget?.fullName}</strong>, memutus sesi login aktif, menandai status{" "}
              <code>offboarded</code>, serta mengalihkan seluruh tiket CS dan tugas terbuka kepada Anda.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <input
            value={offboardReason}
            onChange={(e) => setOffboardReason(e.target.value)}
            placeholder="Alasan offboarding..."
            className="min-h-10 w-full rounded-xl border border-border bg-surface px-3 text-xs"
          />
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => offboardMut.mutate()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Cabut Akses Sekarang
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
