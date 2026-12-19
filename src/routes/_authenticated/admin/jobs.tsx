import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Play, RefreshCcw } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import { AdminError, AdminLoading, AdminPageHeader, EmptyRow, ForbiddenState, useCan } from "@/components/admin/admin-ui";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { SCHEDULED_JOBS, listJobRuns, runJobNow } from "@/lib/jobs.functions";
import { toSafeUiErrorMessage } from "@/lib/utils";

const JOB_STATUS_LABEL: Record<string, string> = {
  success: "Sukses",
  ok: "Sukses",
  error: "Gagal",
  running: "Berjalan",
};

export const Route = createFileRoute("/_authenticated/admin/jobs")({
  head: () => ({
    meta: [
      { title: "Job Terjadwal | Admin Ebrystore" },
      {
        name: "description",
        content: "Pantau job otomatis Ebrystore: kedaluwarsa pesanan, tugas telat, dan pemantauan SLA pengerjaan.",
      },
      { property: "og:title", content: "Job Terjadwal | Admin Ebrystore" },
      { property: "og:description", content: "Status eksekusi job otomatis Ebrystore secara realtime." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminJobs,
});

const dt = (value: string) =>
  new Date(value).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Makassar",
  });

function AdminJobs() {
  const canView = useCan("audit_logs.view");
  const canManage = useCan("settings.manage");
  const fetchRuns = useServerFn(listJobRuns);
  const trigger = useServerFn(runJobNow);
  const queryClient = useQueryClient();
  const [confirmJob, setConfirmJob] = useState<(typeof SCHEDULED_JOBS)[number] | null>(null);

  const { data, isPending, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-job-runs"],
    queryFn: () => fetchRuns(),
    enabled: canView,
  });

  useRealtimeRefresh({
    channel: "admin-job-runs",
    tables: ["scheduled_job_runs"],
    keys: [["admin-job-runs"]],
    enabled: canView,
  });

  const run = useMutation({
    mutationFn: (job: string) => trigger({ data: { job: job as never } }),
    onSuccess: (res: any) => {
      setConfirmJob(null);
      if (res?.forbidden) toast.error("Tidak punya izin menjalankan job.");
      else if (res?.error) toast.error(res.error);
      else toast.success(`Job selesai: ${res?.result?.affected ?? 0} data diproses.`);
      queryClient.invalidateQueries({ queryKey: ["admin-job-runs"] });
    },
    onError: (err) => {
      setConfirmJob(null);
      toast.error(toSafeUiErrorMessage(err, "Job gagal dijalankan."));
    },
  });

  if (!canView) return <ForbiddenState permission="audit_logs.view" />;
  if ((data as any)?.forbidden) return <ForbiddenState permission={(data as any).permission} />;

  const runs = (data as any)?.items ?? [];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        crumb="Job Terjadwal"
        title="Job terjadwal"
        description="Pekerjaan otomatis yang berjalan di server: kedaluwarsa pesanan, eskalasi tugas telat, dan pemantauan SLA."
      />

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {SCHEDULED_JOBS.map((job) => {
          const last = runs.find((r: any) => r.job_name === job.name);
          return (
            <div key={job.name} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{job.label}</p>
                  <p className="text-xs text-muted-foreground">{job.schedule}</p>
                </div>
                <Badge variant={last?.status === "error" ? "destructive" : "secondary"}>
                  {last ? (last.status === "error" ? "Gagal" : "Aktif") : "Aktif"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">{job.description}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {last
                  ? `Terakhir: ${dt(last.started_at)} · ${last.affected_count} data`
                  : "Belum pernah tercatat"}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11 w-full"
                disabled={!canManage || run.isPending}
                title={!canManage ? "Butuh izin settings.manage untuk menjalankan job manual" : undefined}
                onClick={() => setConfirmJob(job)}
              >
                <Play className="mr-2 size-4" aria-hidden="true" /> Jalankan sekarang
              </Button>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Riwayat eksekusi</h2>
        <Button size="sm" variant="ghost" className="min-h-10" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCcw className="mr-2 size-4" aria-hidden="true" /> Segarkan
        </Button>
      </div>

      {isPending ? (
        <AdminLoading />
      ) : error ? (
        <AdminError />
      ) : (data as any).forbidden ? (
        <ForbiddenState permission={(data as any).permission} />
      ) : (data as any).error ? (
        <AdminError message={(data as any).error} />
      ) : runs.length === 0 ? (
        <EmptyRow message="Belum ada eksekusi job yang tercatat." />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {runs.map((r: any) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm">
              <Badge variant={r.status === "error" ? "destructive" : "secondary"}>
                {JOB_STATUS_LABEL[r.status] ?? r.status}
              </Badge>
              <span className="font-mono text-xs font-medium">{r.job_name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{r.affected_count} data</span>
              <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                {dt(r.started_at)}
              </span>
              {r.error_message ? (
                <p className="w-full text-xs text-destructive">
                  {toSafeUiErrorMessage(
                    r.error_message,
                    "Eksekusi job mencatat kegagalan. Periksa log server.",
                  )}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {/* Safety AlertDialog wajib sebelum eksekusi manual job server */}
      <AlertDialog
        open={confirmJob !== null}
        onOpenChange={(o) => (!o ? setConfirmJob(null) : null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Jalankan job server secara manual?</AlertDialogTitle>
            <AlertDialogDescription>
              Job ini langsung memproses data produksi sesuai aturan terjadwalnya.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmJob ? (
            <div className="space-y-1 rounded-xl border border-border bg-surface p-3.5 text-sm">
              <p className="font-semibold text-foreground">{confirmJob.label}</p>
              <p className="font-mono text-xs text-muted-foreground">{confirmJob.name}</p>
              <p className="pt-1 text-xs text-muted-foreground">{confirmJob.description}</p>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus className="min-h-11" disabled={run.isPending}>
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              disabled={run.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (!confirmJob) return;
                run.mutate(confirmJob.name);
              }}
            >
              {run.isPending ? "Menjalankan…" : "Ya, jalankan sekarang"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
