import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Mail,
  Package,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  Initial,
  Pager,
  SearchField,
  StatusTabs,
  useAccess,
  useCan,
} from "@/components/admin/admin-ui";
import { formatRupiah } from "@/components/admin/digiflazz/shared";
import { formatDateTime } from "@/components/admin/tx-ui";
import {
  OwnerAdjustBalanceDialog,
  OwnerEditUserDialog,
  type EditableUserTarget,
} from "@/components/admin/users/user-edit-dialogs";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ROLE_LABELS } from "@/lib/admin-nav";
import {
  enrichAdminUsers,
  type AdminUserEnrichment,
} from "@/lib/admin-user-management.functions";
import { changeUserRole, listAdminUsers } from "@/lib/admin.functions";
import { DIGIFLAZZ_RESELLER_TIER_LABELS } from "@/lib/digiflazz";
import { cn, toSafeUiErrorMessage } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/pengguna")({
  validateSearch: (search: Record<string, unknown>): { q?: string } =>
    typeof search.q === "string" && search.q.trim() ? { q: search.q } : {},
  head: () => ({
    meta: [
      { title: "Pengguna & Peran | Admin Ebrystore" },
      {
        name: "description",
        content:
          "Cari pengguna, lihat peran, kelola akses Reseller Produk Digital & Digiflazz, serta sesuaikan saldo dengan audit penuh.",
      },
      { property: "og:title", content: "Pengguna & Peran | Admin Ebrystore" },
      { property: "og:description", content: "Manajemen pengguna, reseller, saldo, dan peran Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPengguna,
});

const PAGE_SIZE = 15;
const ROLES = ["customer", "seller", "operator", "support", "finance", "admin", "super_admin"] as const;

function roleClass(role: string) {
  if (role === "super_admin") return "border-foreground bg-foreground text-background";
  if (role === "admin") return "border-accent/40 bg-accent/10 text-accent";
  if (role === "customer") return "border-border bg-muted text-muted-foreground";
  return "border-info/30 bg-info/10 text-info";
}

type PendingChange = {
  userId: string;
  label: string;
  role: string;
  action: "assign" | "remove";
};

function AdminPengguna() {
  const qc = useQueryClient();
  const { isSuperAdmin } = useAccess();
  const canView = useCan("users.view");
  const canManage = useCan("roles.manage");
  const canManageSettings = useCan("settings.manage");
  const canVerifyPayments = useCan("payments.verify");
  const canOpenDigiflazz = canManageSettings && canVerifyPayments;
  const routeSearch = Route.useSearch();

  const [searchInput, setSearchInput] = useState(routeSearch.q ?? "");
  const [search, setSearch] = useState(routeSearch.q ?? "");
  const [role, setRole] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [draftRole, setDraftRole] = useState<Record<string, string>>({});
  const [editTarget, setEditTarget] = useState<EditableUserTarget | null>(null);
  const [balanceTarget, setBalanceTarget] = useState<EditableUserTarget | null>(null);

  useEffect(() => {
    if (!routeSearch.q) return;
    setSearchInput(routeSearch.q);
    setSearch(routeSearch.q);
    setPage(1);
  }, [routeSearch.q]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim().slice(0, 120));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchUsers = useServerFn(listAdminUsers);
  const fetchEnrichment = useServerFn(enrichAdminUsers);
  const change = useServerFn(changeUserRole);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-users", search, role, page],
    queryFn: () => fetchUsers({ data: { search, role: role as any, page, pageSize: PAGE_SIZE } }),
    enabled: canView,
  });

  const visibleUserIds = useMemo(
    () => (data && !data.forbidden && !data.error ? data.items.map((u: any) => String(u.userId)) : []),
    [data],
  );

  const enrichmentQ = useQuery({
    queryKey: ["admin-users-enrichment", visibleUserIds],
    queryFn: () => fetchEnrichment({ data: { userIds: visibleUserIds } }),
    enabled: canView && visibleUserIds.length > 0,
  });

  const enrichByUser = useMemo(() => {
    const map = new Map<string, AdminUserEnrichment>();
    if (enrichmentQ.data?.ok) {
      for (const row of enrichmentQ.data.items) {
        map.set(row.user_id, row);
      }
    }
    return map;
  }, [enrichmentQ.data]);

  const mutation = useMutation({
    mutationFn: (payload: { userId: string; role: string; action: "assign" | "remove" }) =>
      change({ data: payload as any }),
    onSuccess: (res: any, payload) => {
      if (res?.forbidden) return toast.error(`Izin ${res.permission} dibutuhkan.`);
      if (!res.ok) return toast.error(res.message);
      toast.success(res.message);
      setPending(null);
      setDraftRole((d) => ({ ...d, [payload.userId]: "" }));
      void qc.invalidateQueries({ queryKey: ["admin-users"] });
      void qc.invalidateQueries({ queryKey: ["admin-audit"] });
      void qc.invalidateQueries({ queryKey: ["my-access"] });
    },
    onError: (e: any) => toast.error(toSafeUiErrorMessage(e, "Gagal mengubah peran.")),
  });

  if (!canView) return <ForbiddenState permission="users.view" />;

  const toTarget = (u: any): EditableUserTarget => ({
    userId: u.userId,
    fullName: u.fullName ?? null,
    email: u.email ?? null,
    phone: u.phone ?? null,
    enrichment: enrichByUser.get(u.userId) ?? null,
  });

  return (
    <div className="space-y-5">
      <AdminPageHeader
        crumb="Pengguna & Peran"
        title="Pengguna, reseller & saldo"
        description="Cari pengguna, kelola peran, atur status Reseller (Produk Digital & Digiflazz), dan sesuaikan saldo dengan jejak audit penuh."
        actions={
          canOpenDigiflazz ? (
            <Button asChild size="sm" variant="outline" className="min-h-10 gap-1.5">
              <Link to="/admin/settings/digiflazz" search={{ tab: "reseller" }}>
                <Smartphone className="size-4" aria-hidden="true" />
                Daftar Reseller Digiflazz
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <StatusTabs
          label="Filter peran"
          value={role}
          onChange={(v) => {
            setRole(v);
            setPage(1);
          }}
          options={[
            { value: "all", label: "Semua" },
            ...ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] ?? r })),
          ]}
        />
        <SearchField
          id="user-search"
          label="Cari pengguna"
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Cari nama atau email..."
          className="lg:w-72"
        />
      </div>

      {isPending ? (
        <AdminLoading />
      ) : error ? (
        <AdminError />
      ) : data.forbidden ? (
        <ForbiddenState permission={data.permission} />
      ) : data.error ? (
        <AdminError message={data.error} />
      ) : data.items.length === 0 ? (
        <EmptyRow message="Tidak ada pengguna yang cocok." />
      ) : (
        <>
          {/* Mobile cards */}
          <ul className="space-y-2 md:hidden" aria-label="Daftar pengguna">
            {data.items.map((u: any) => {
              const label = u.email ?? u.userId;
              const available = ROLES.filter((r) => !u.roles.includes(r));
              const isStaff = u.roles.some((r: string) => r !== "customer");
              const enrich = enrichByUser.get(u.userId);
              return (
                <li
                  key={u.userId}
                  className="space-y-3 rounded-xl border border-border bg-card p-4"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <Initial name={u.fullName ?? u.email} className="size-9" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate font-semibold">
                        <span className="truncate">{u.fullName ?? "(tanpa nama)"}</span>
                        {isStaff ? (
                          <ShieldCheck className="size-4 shrink-0 text-accent" aria-label="Staf" />
                        ) : null}
                      </p>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{u.email ?? u.userId}</span>
                        </span>
                        {u.phone ? (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                            {u.phone}
                          </span>
                        ) : null}
                      </div>

                      {/* Saldo & Status Reseller */}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 font-mono font-semibold tabular-nums text-foreground">
                          <Wallet className="size-3 text-primary" aria-hidden="true" />
                          {formatRupiah(enrich?.balance_idr ?? "0")}
                        </span>
                        {enrich?.digital_reseller_enabled ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-info/35 bg-info/10 text-[11px] text-info"
                          >
                            <Package className="size-3" aria-hidden="true" />
                            Reseller Digital
                          </Badge>
                        ) : null}
                        {enrich?.digiflazz_reseller_enabled ? (
                          <Badge
                            variant="outline"
                            className="gap-1 border-success/35 bg-success/10 text-[11px] text-success"
                          >
                            <Smartphone className="size-3" aria-hidden="true" />
                            Digiflazz · {DIGIFLAZZ_RESELLER_TIER_LABELS[enrich.digiflazz_tier]}
                          </Badge>
                        ) : null}
                      </div>

                      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Peran">
                        {u.roles.length === 0 ? (
                          <li className="text-xs text-muted-foreground">Belum punya peran</li>
                        ) : (
                          u.roles.map((r: string) => (
                            <li
                              key={r}
                              className={cn(
                                "inline-flex items-center rounded-full border text-xs font-semibold",
                                roleClass(r),
                                canManage ? "py-0 pl-2.5 pr-0.5" : "px-2.5 py-1",
                              )}
                            >
                              {ROLE_LABELS[r] ?? r}
                              {canManage ? (
                                <button
                                  type="button"
                                  aria-label={`Cabut peran ${ROLE_LABELS[r] ?? r} dari ${label}`}
                                  className="grid size-9 place-items-center rounded-full opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  onClick={() =>
                                    setPending({
                                      userId: u.userId,
                                      label,
                                      role: r,
                                      action: "remove",
                                    })
                                  }
                                >
                                  <X className="size-3.5" aria-hidden="true" />
                                </button>
                              ) : null}
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                  </div>

                  {isSuperAdmin ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 gap-1.5"
                        onClick={() => setEditTarget(toTarget(u))}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                        Edit User
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 gap-1.5"
                        onClick={() => setBalanceTarget(toTarget(u))}
                      >
                        <Wallet className="size-4" aria-hidden="true" />
                        Edit Saldo
                      </Button>
                    </div>
                  ) : null}

                  {canManage && available.length > 0 ? (
                    <div className="flex gap-2">
                      <Select
                        value={draftRole[u.userId] ?? ""}
                        onValueChange={(v) => setDraftRole({ ...draftRole, [u.userId]: v })}
                      >
                        <SelectTrigger
                          className="min-h-11 min-w-0 flex-1"
                          aria-label={`Pilih peran untuk ${label}`}
                        >
                          <SelectValue placeholder="Tambah peran" />
                        </SelectTrigger>
                        <SelectContent>
                          {available.map((r) => (
                            <SelectItem key={r} value={r}>
                              {ROLE_LABELS[r] ?? r}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        className="min-h-11 shrink-0"
                        disabled={!draftRole[u.userId]}
                        onClick={() =>
                          setPending({
                            userId: u.userId,
                            label,
                            role: draftRole[u.userId]!,
                            action: "assign",
                          })
                        }
                      >
                        <Plus className="size-4" aria-hidden="true" />
                        Beri
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {/* Desktop High-Density Table */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Tabel daftar pengguna, reseller, saldo, dan peran"
            className="hidden overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:block"
          >
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Pengguna</TableHead>
                  <TableHead>Kontak</TableHead>
                  <TableHead>Saldo &amp; Reseller</TableHead>
                  <TableHead>Peran Aktif</TableHead>
                  <TableHead>Bergabung</TableHead>
                  {canManage || isSuperAdmin ? (
                    <TableHead className="text-right">Kelola</TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((u: any) => {
                  const label = u.email ?? u.userId;
                  const available = ROLES.filter((r) => !u.roles.includes(r));
                  const isStaff = u.roles.some((r: string) => r !== "customer");
                  const enrich = enrichByUser.get(u.userId);
                  return (
                    <TableRow key={u.userId}>
                      <TableCell className="py-2.5">
                        <div className="flex items-center gap-2.5">
                          <Initial name={u.fullName ?? u.email} className="size-8 text-xs" />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                              <span className="truncate">{u.fullName ?? "(tanpa nama)"}</span>
                              {isStaff ? (
                                <ShieldCheck
                                  className="size-3.5 shrink-0 text-accent"
                                  aria-label="Staf"
                                />
                              ) : null}
                            </p>
                            {enrich?.store_name ? (
                              <p className="truncate text-[11px] text-muted-foreground">
                                Toko: {enrich.store_name}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 text-xs text-muted-foreground">
                        <p className="max-w-48 truncate text-foreground">{u.email ?? u.userId}</p>
                        {u.phone ? <p className="font-mono tabular-nums">{u.phone}</p> : null}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <p className="font-mono text-xs font-bold tabular-nums text-foreground">
                          {formatRupiah(enrich?.balance_idr ?? "0")}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {enrich?.digital_reseller_enabled ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-info/35 bg-info/10 px-1.5 py-0 text-[10px] font-medium text-info"
                            >
                              <Package className="size-2.5" aria-hidden="true" />
                              Digital
                            </Badge>
                          ) : null}
                          {enrich?.digiflazz_reseller_enabled ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-success/35 bg-success/10 px-1.5 py-0 text-[10px] font-medium text-success"
                            >
                              <Smartphone className="size-2.5" aria-hidden="true" />
                              Digiflazz ({DIGIFLAZZ_RESELLER_TIER_LABELS[enrich.digiflazz_tier]})
                            </Badge>
                          ) : null}
                          {!enrich?.digital_reseller_enabled &&
                          !enrich?.digiflazz_reseller_enabled ? (
                            <span className="text-[11px] text-muted-foreground">Reguler</span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {u.roles.length === 0 ? (
                            <span className="text-xs text-muted-foreground">-</span>
                          ) : (
                            u.roles.map((r: string) => (
                              <span
                                key={r}
                                className={cn(
                                  "inline-flex items-center rounded-full border text-[11px] font-semibold",
                                  roleClass(r),
                                  canManage ? "py-0 pl-2.5 pr-0.5" : "px-2.5 py-0.5",
                                )}
                              >
                                {ROLE_LABELS[r] ?? r}
                                {canManage ? (
                                  <button
                                    type="button"
                                    aria-label={`Cabut peran ${ROLE_LABELS[r] ?? r} dari ${label}`}
                                    className="grid size-7 place-items-center rounded-full opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() =>
                                      setPending({
                                        userId: u.userId,
                                        label,
                                        role: r,
                                        action: "remove",
                                      })
                                    }
                                  >
                                    <X className="size-3" aria-hidden="true" />
                                  </button>
                                ) : null}
                              </span>
                            ))
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="py-2.5 text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(u.createdAt)}
                      </TableCell>
                      {canManage || isSuperAdmin ? (
                        <TableCell className="py-2.5 text-right">
                          <div className="flex flex-col items-end gap-1.5">
                            {isSuperAdmin ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 gap-1 text-xs"
                                  onClick={() => setEditTarget(toTarget(u))}
                                >
                                  <Pencil className="size-3" aria-hidden="true" />
                                  Edit User
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 gap-1 text-xs"
                                  onClick={() => setBalanceTarget(toTarget(u))}
                                >
                                  <Wallet className="size-3" aria-hidden="true" />
                                  Saldo
                                </Button>
                              </div>
                            ) : null}

                            {canManage && available.length > 0 ? (
                              <div className="flex w-52 items-center gap-1.5">
                                <Select
                                  value={draftRole[u.userId] ?? ""}
                                  onValueChange={(v) =>
                                    setDraftRole({ ...draftRole, [u.userId]: v })
                                  }
                                >
                                  <SelectTrigger
                                    className="h-8 min-w-0 flex-1 text-xs"
                                    aria-label={`Pilih peran untuk ${label}`}
                                  >
                                    <SelectValue placeholder="Tambah peran" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {available.map((r) => (
                                      <SelectItem key={r} value={r}>
                                        {ROLE_LABELS[r] ?? r}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 shrink-0 text-xs"
                                  disabled={!draftRole[u.userId]}
                                  onClick={() =>
                                    setPending({
                                      userId: u.userId,
                                      label,
                                      role: draftRole[u.userId]!,
                                      action: "assign",
                                    })
                                  }
                                >
                                  <Plus className="size-3" aria-hidden="true" />
                                  Beri
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />
        </>
      )}

      {/* Owner Dialog: Edit User (Profil + 2 Opsi Reseller Digital & Digiflazz) */}
      <OwnerEditUserDialog target={editTarget} onClose={() => setEditTarget(null)} />

      {/* Owner Dialog: Edit Saldo Pengguna (Ledger-Only + Konfirmasi 2-Langkah) */}
      <OwnerAdjustBalanceDialog target={balanceTarget} onClose={() => setBalanceTarget(null)} />

      {/* Konfirmasi Ubah Peran */}
      <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.action === "assign" ? "Berikan peran?" : "Cabut peran?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Peran <strong>{pending ? (ROLE_LABELS[pending.role] ?? pending.role) : ""}</strong>{" "}
              {pending?.action === "assign" ? "akan diberikan kepada" : "akan dicabut dari"}{" "}
              {pending?.label}. Perubahan ini dicatat di audit log. Super admin terakhir tidak dapat
              dicabut dan Anda tidak dapat mengubah peran akun sendiri.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus className="min-h-11">
              Batal
            </AlertDialogCancel>
            <AlertDialogAction
              className={cn(
                "min-h-11",
                pending?.action === "remove"
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : undefined,
              )}
              disabled={mutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (pending)
                  mutation.mutate({
                    userId: pending.userId,
                    role: pending.role,
                    action: pending.action,
                  });
              }}
            >
              {mutation.isPending
                ? "Memproses..."
                : pending?.action === "remove"
                  ? "Cabut peran"
                  : "Berikan peran"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
