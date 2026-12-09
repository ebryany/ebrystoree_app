import { Fragment, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  ForbiddenState,
  SearchField,
  useCan,
} from "@/components/admin/admin-ui";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABELS } from "@/lib/admin-nav";
import { getPermissionMatrix, setRolePermission } from "@/lib/admin.functions";
import { toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/izin")({
  head: () => ({
    meta: [
      { title: "Matriks Izin | Admin Ebrystore" },
      { name: "description", content: "Kelola izin granular per peran untuk dashboard admin Ebrystore." },
      { property: "og:title", content: "Matriks Izin | Admin Ebrystore" },
      { property: "og:description", content: "Pengaturan RBAC granular Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminIzin,
});

function domainForKey(key: string): string {
  const prefix = key.split(".")[0] ?? "lainnya";
  const map: Record<string, string> = {
    admin: "Dashboard",
    orders: "Order & Fulfillment",
    payments: "Pembayaran & Saldo",
    refunds: "Refund",
    payouts: "Payout Seller",
    tasks: "Task Operasional",
    products: "Produk & Katalog",
    services: "Layanan & Jasa",
    articles: "Konten & Artikel",
    sellers: "Marketplace & Seller",
    users: "Pengguna & Akses",
    roles: "Pengguna & Akses",
    permissions: "Pengguna & Akses",
    audit_logs: "Keamanan & Audit",
    security: "Keamanan & Audit",
    notifications: "Notifikasi",
    reports: "Laporan",
    settings: "Pengaturan",
  };
  return map[prefix] ?? "Lainnya";
}

function AdminIzin() {
  const qc = useQueryClient();
  const canView = useCan("permissions.view");
  const canManage = useCan("permissions.manage");
  const [search, setSearch] = useState("");
  const fetchMatrix = useServerFn(getPermissionMatrix);
  const setPerm = useServerFn(setRolePermission);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-permissions"],
    queryFn: () => fetchMatrix({}),
    enabled: canView,
  });

  const mutation = useMutation({
    mutationFn: (payload: { role: string; permissionKey: string; enabled: boolean }) =>
      setPerm({ data: payload as any }),
    onSuccess: (res: any) => {
      if (res?.forbidden) return toast.error("Anda tidak memiliki izin untuk melakukan tindakan ini.");
      if (!res.ok) return toast.error(res.message);
      toast.success(res.message);
      void qc.invalidateQueries({ queryKey: ["admin-permissions"] });
      void qc.invalidateQueries({ queryKey: ["my-access"] });
      void qc.invalidateQueries({ queryKey: ["admin-audit"] });
    },
    onError: (e: any) => toast.error(toSafeUiErrorMessage(e, "Gagal memperbarui izin.")),
  });

  const grouped = useMemo(() => {
    const perms: any[] = data && !data.forbidden ? (data.permissions ?? []) : [];
    const q = search.trim().toLowerCase();
    const filtered = !q
      ? perms
      : perms.filter(
          (p) =>
            String(p.key ?? "").toLowerCase().includes(q) ||
            String(p.description ?? "").toLowerCase().includes(q),
        );
    const map = new Map<string, any[]>();
    for (const p of filtered) {
      const domain = domainForKey(String(p.key));
      const list = map.get(domain) ?? [];
      list.push(p);
      map.set(domain, list);
    }
    return Array.from(map.entries());
  }, [data, search]);

  if (!canView) return <ForbiddenState permission="permissions.view" />;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        crumb="Matriks Izin"
        title="Matriks izin per peran"
        description="Izin super admin dikunci sistem. Anda tidak dapat mengubah izin peran milik sendiri."
      />

      <SearchField
        id="izin-search"
        label="Cari izin"
        value={search}
        onChange={setSearch}
        placeholder="Cari kunci izin atau deskripsi (mis. orders, payments)…"
        className="max-w-md"
      />

      {isPending ? (
        <AdminLoading />
      ) : error ? (
        <AdminError />
      ) : data.forbidden ? (
        <ForbiddenState permission={data.permission} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="sticky left-0 z-10 min-w-64 bg-card shadow-[1px_0_0_var(--color-border)]">
                  Izin
                </TableHead>
                {data.roles.map((r: string) => (
                  <TableHead key={r} className="min-w-24 text-center text-xs">
                    {ROLE_LABELS[r] ?? r}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {grouped.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={data.roles.length + 1}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    Tidak ada kunci izin yang cocok dengan pencarian "{search.trim()}".
                  </TableCell>
                </TableRow>
              ) : (
                grouped.map(([domain, perms]) => (
                <Fragment key={domain}>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableCell
                      colSpan={data.roles.length + 1}
                      className="py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      {domain} ({perms.length})
                    </TableCell>
                  </TableRow>
                  {perms.map((p: any) => (
                    <TableRow key={p.key}>
                      <TableCell className="sticky left-0 z-10 bg-card align-top shadow-[1px_0_0_var(--color-border)]">
                        <p className="font-mono text-xs font-semibold text-foreground">
                          {p.key}
                          {p.is_transactional ? (
                            <Badge variant="outline" className="ml-2 font-sans text-[10px]">
                              Transaksional
                            </Badge>
                          ) : null}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{p.description}</p>
                      </TableCell>
                      {data.roles.map((r: string) => {
                        const enabled =
                          r === "super_admin" ||
                          data.mapping.some(
                            (m: any) => m.role === r && m.permission_key === p.key,
                          );
                        return (
                          <TableCell key={r} className="p-0 text-center">
                            <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                              <Checkbox
                                checked={enabled}
                                disabled={!canManage || r === "super_admin" || mutation.isPending}
                                aria-label={`${p.key} untuk ${r}`}
                                onCheckedChange={(v) =>
                                  mutation.mutate({
                                    role: r,
                                    permissionKey: p.key,
                                    enabled: v === true,
                                  })
                                }
                              />
                            </label>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </Fragment>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
