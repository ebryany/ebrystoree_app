import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { runSocRetentionCleanup } from "@/lib/security-soc.functions";

export const Route = createFileRoute("/as/see/securityserv/rules")({
  component: SocRulesAndRetentionPage,
});

function SocRulesAndRetentionPage() {
  const cleanupFn = useServerFn(runSocRetentionCleanup);
  const [retentionDays, setRetentionDays] = useState(90);

  const cleanMut = useMutation({
    mutationFn: () => cleanupFn({ data: { retentionDays } }),
    onSuccess: (r) => {
      if (!r.ok) toast.error(r.error);
      else toast.success(`Retensi selesai: ${r.deletedCount} event lama dibersihkan.`);
    },
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          Retensi &amp; Pembersihan `security_events`
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Jalankan RPC `cleanup_old_security_events` agar tabel pemantauan tetap ringan dan patuh kebijakan retensi. Memerlukan izin `security.settings.manage`.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="text-xs font-medium text-foreground">Simpan data (hari)</label>
            <Input
              type="number"
              min={30}
              max={365}
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value) || 90)}
              className="mt-1 w-32 tabular-nums"
            />
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={cleanMut.isPending}>
                <Trash2 className="mr-1.5 size-4" aria-hidden="true" />
                Bersihkan Event Lama
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Bersihkan security_events lebih tua dari {retentionDays} hari?</AlertDialogTitle>
                <AlertDialogDescription>
                  Event keamanan yang sudah selesai dan melewati batas {retentionDays} hari akan dihapus dari tabel utama dan aksi ini dicatat di audit_logs.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Batal</AlertDialogCancel>
                <AlertDialogAction onClick={() => cleanMut.mutate()}>
                  Jalankan Pembersihan
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-display text-base font-semibold text-foreground">
          Integrasi Panel Keamanan Terkait
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Pintasan cepat ke pengelola kebijakan terkait pada portal Admin dan Social Admin.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/settings/security">Security Center Lama (/admin)</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/see/as/socialadmin/pengaturan">Guardrail &amp; Kill-Switch Teras</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/izin">Matriks RBAC Admin</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
