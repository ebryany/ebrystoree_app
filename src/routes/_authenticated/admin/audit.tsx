import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye } from "@/components/icons/lucide-compat";

import {
  AdminError,
  AdminLoading,
  AdminPageHeader,
  EmptyRow,
  ForbiddenState,
  Pager,
  SearchField,
} from "@/components/admin/admin-ui";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAuditLogs } from "@/lib/admin.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/audit")({
  head: () => ({
    meta: [
      { title: "Audit Log | Admin Ebrystore" },
      { name: "description", content: "Riwayat tindakan admin Ebrystore: siapa, apa, kapan, dan perubahan datanya." },
      { property: "og:title", content: "Audit Log | Admin Ebrystore" },
      { property: "og:description", content: "Jejak audit dashboard admin Ebrystore." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminAudit,
});

const PAGE_SIZE = 15;

const ENTITY_OPTIONS = [
  { value: "all", label: "Semua entitas" },
  { value: "order", label: "Order" },
  { value: "payment", label: "Pembayaran" },
  { value: "credit_topups", label: "Isi Saldo" },
  { value: "refund", label: "Refund" },
  { value: "withdrawal", label: "Payout" },
  { value: "store", label: "Seller / Toko" },
  { value: "digital_products", label: "Produk Digital (Platform)" },
  { value: "digital_product", label: "Moderasi Produk Seller" },
  { value: "services", label: "Layanan Platform" },
  { value: "marketplace_service", label: "Jasa Seller" },
  { value: "articles", label: "Artikel" },
  { value: "system_settings", label: "Pengaturan Sistem" },
  { value: "website_setting", label: "Pengaturan Website" },
  { value: "wa_config", label: "WhatsApp Gateway" },
  { value: "user_roles", label: "Peran Pengguna" },
  { value: "role_permissions", label: "Izin Peran" },
];

function formatValue(val: unknown): string {
  if (val === undefined) return "(tidak ada)";
  if (val === null) return "null";
  if (typeof val === "object") return JSON.stringify(val, null, 2);
  return String(val);
}

function buildDiffRows(before: unknown, after: unknown) {
  const bObj = before && typeof before === "object" && !Array.isArray(before) ? (before as Record<string, unknown>) : {};
  const aObj = after && typeof after === "object" && !Array.isArray(after) ? (after as Record<string, unknown>) : {};
  const keys = Array.from(new Set([...Object.keys(bObj), ...Object.keys(aObj)])).sort();
  return keys.map((key) => {
    const bVal = bObj[key];
    const aVal = aObj[key];
    const changed = JSON.stringify(bVal) !== JSON.stringify(aVal);
    return { key, before: bVal, after: aVal, changed };
  });
}

function AdminAudit() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [entityType, setEntityType] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<any | null>(null);
  const fetchLogs = useServerFn(listAuditLogs);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim().slice(0, 120));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data, isPending, error } = useQuery({
    queryKey: ["admin-audit", search, entityType, page],
    queryFn: () => fetchLogs({ data: { search, entityType, page, pageSize: PAGE_SIZE } }),
  });

  const diffRows = useMemo(
    () => (selected ? buildDiffRows(selected.before_json, selected.after_json) : []),
    [selected],
  );

  return (
    <div className="space-y-5">
      <AdminPageHeader
        crumb="Audit Log"
        title="Audit log"
        description="Catatan tindakan sensitif: aktor, aksi, entitas, perubahan data sebelum dan sesudah, serta waktu."
      />

      <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_220px]">
        <SearchField
          id="audit-search"
          label="Cari audit log"
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Cari aksi, contoh: product.update atau settings…"
        />
        <Select
          value={entityType}
          onValueChange={(v) => {
            setEntityType(v);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label="Filter entitas" className="min-h-11 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ENTITY_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
        <EmptyRow message="Belum ada catatan audit pada filter ini." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Waktu</TableHead>
                  <TableHead>Aksi</TableHead>
                  <TableHead>Entitas</TableHead>
                  <TableHead>Aktor</TableHead>
                  <TableHead className="text-right">Perubahan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((a: any) => {
                  const hasDiff = a.before_json != null || a.after_json != null;
                  return (
                    <TableRow key={a.id}>
                      <TableCell className="whitespace-nowrap py-2.5 text-xs text-muted-foreground tabular-nums">
                        {new Date(a.created_at).toLocaleString("id-ID")}
                      </TableCell>
                      <TableCell className="py-2.5">
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {a.action}
                        </Badge>
                        {a.reason ? (
                          <p className="mt-1 max-w-xs truncate text-xs text-muted-foreground">
                            {a.reason}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-52 py-2.5">
                        <p className="truncate text-xs font-medium">{a.entity_type}</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {a.entity_id ?? "-"}
                        </p>
                      </TableCell>
                      <TableCell className="max-w-44 py-2.5">
                        <p className="truncate text-xs font-medium">{a.actor_role ?? "-"}</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {a.ip ?? "-"}
                        </p>
                      </TableCell>
                      <TableCell className="py-2.5 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-9 gap-1.5"
                          onClick={() => setSelected(a)}
                        >
                          <Eye className="size-3.5" aria-hidden="true" />
                          {hasDiff ? "Lihat diff" : "Detail"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <Pager page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />
        </>
      )}

      {/* Slide-over Audit Diff Viewer (before_json vs after_json) */}
      <Sheet open={selected !== null} onOpenChange={(o) => (!o ? setSelected(null) : null)}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
          <SheetHeader className="border-b border-border px-5 py-4 text-left">
            <SheetTitle className="font-mono text-sm font-bold">
              {selected?.action ?? "Detail Audit"}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {selected
                ? `${selected.entity_type} · ${new Date(selected.created_at).toLocaleString("id-ID")}`
                : ""}
            </SheetDescription>
          </SheetHeader>

          {selected ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-3.5 text-xs">
                <div>
                  <dt className="text-muted-foreground">ID Entitas</dt>
                  <dd className="mt-0.5 break-all font-mono font-medium">
                    {selected.entity_id ?? "-"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Peran &amp; IP Aktor</dt>
                  <dd className="mt-0.5 font-medium">
                    {selected.actor_role ?? "-"} ·{" "}
                    <span className="font-mono text-muted-foreground">{selected.ip ?? "-"}</span>
                  </dd>
                </div>
                {selected.reason ? (
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Alasan / Catatan</dt>
                    <dd className="mt-0.5 font-medium text-foreground">{selected.reason}</dd>
                  </div>
                ) : null}
              </dl>

              {diffRows.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Perbandingan data (Sebelum vs Sesudah)
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="text-xs">Field</TableHead>
                          <TableHead className="text-xs">Sebelum</TableHead>
                          <TableHead className="text-xs">Sesudah</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {diffRows.map((row) => (
                          <TableRow
                            key={row.key}
                            className={cn(row.changed && "bg-warning/8 hover:bg-warning/12")}
                          >
                            <TableCell className="align-top font-mono text-xs font-semibold">
                              {row.key}
                            </TableCell>
                            <TableCell className="max-w-52 align-top font-mono text-[11px] text-muted-foreground">
                              <pre className="whitespace-pre-wrap break-words">
                                {formatValue(row.before)}
                              </pre>
                            </TableCell>
                            <TableCell
                              className={cn(
                                "max-w-52 align-top font-mono text-[11px]",
                                row.changed
                                  ? "font-semibold text-foreground"
                                  : "text-muted-foreground",
                              )}
                            >
                              <pre className="whitespace-pre-wrap break-words">
                                {formatValue(row.after)}
                              </pre>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  Tidak ada payload perubahan sebelum/sesudah pada entri audit ini.
                </p>
              )}
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
