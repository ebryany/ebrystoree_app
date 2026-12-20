import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldCheck } from "@/components/icons/lucide-compat";
import {
  createNataAdminMember,
  listNataAdminTeamAndAudit,
  manageNataAdminMember,
} from "@/lib/natagamestore/admin.functions";
import { NataAdminShell } from "./nata-admin-shell";

export function NataAdminTeamView() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<"owner" | "operator">("operator");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["nata-admin-team"],
    queryFn: () => listNataAdminTeamAndAudit(),
    staleTime: 20_000,
  });

  const isOwner = !data?.unauthenticated && data?.currentRole === "owner";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await createNataAdminMember({
        data: { email: email.trim(), fullName: fullName.trim(), role, password },
      });
      if (res.ok) {
        setEmail("");
        setFullName("");
        setPassword("");
        setMsg({ ok: true, text: "Anggota admin baru berhasil dibuat." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-team"] });
      } else {
        setMsg({ ok: false, text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="team"
      title="Tim Admin & Audit Log"
      subtitle="Kelola akun Owner dan Operator khusus NataGamestore secara terisolasi, lengkap dengan catatan audit."
    >
      {msg ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold ${
            msg.ok
              ? "border border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border border-rose-500/35 bg-rose-500/10 text-rose-200"
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {isOwner ? (
          <form onSubmit={handleCreate} className="nata-card space-y-3 p-5 lg:col-span-4">
            <h2 className="text-sm font-bold text-[var(--nata-text)]">Tambah Admin NataGamestore</h2>
            <div>
              <label className="block text-xs font-bold">Nama Lengkap</label>
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Email</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold">Peran</label>
              <select value={role} onChange={(e) => setRole(e.target.value as any)} className="nata-input mt-1 !text-xs">
                <option value="operator">Operator (Kelola Pesanan & Katalog)</option>
                <option value="owner">Owner (Akses Penuh termasuk QRIS & Brand)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold">Kata Sandi (min. 10 karakter)</label>
              <input type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} className="nata-input mt-1 !text-xs" />
            </div>
            <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
              <Plus className="h-4 w-4" />
              Buat Akun Admin
            </button>
          </form>
        ) : null}

        <div className={`space-y-3 ${isOwner ? "lg:col-span-8" : "lg:col-span-12"}`}>
          <h2 className="text-sm font-bold text-[var(--nata-text)]">Daftar Akun Admin</h2>
          <div className="space-y-2.5">
            {(data?.members ?? []).map((m: any) => (
              <div key={m.id} className="nata-card flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[var(--nata-text)]">{m.full_name}</span>
                    <span className="rounded bg-[var(--nata-surface-2)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--nata-accent)]">
                      {m.role}
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        m.is_active ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {m.is_active ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--nata-muted)]">{m.email}</div>
                </div>

                {isOwner ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await manageNataAdminMember({
                          data: { memberId: m.id, action: "toggle_active", isActive: !m.is_active },
                        });
                        setMsg({
                          ok: res.ok,
                          text: res.ok ? "Status akun diperbarui." : res.error,
                        });
                        await qc.invalidateQueries({ queryKey: ["nata-admin-team"] });
                      }}
                      className="nata-btn-secondary !py-1.5 !px-3 !text-xs"
                    >
                      {m.is_active ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Audit Log */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--nata-accent)]" />
          <h2 className="text-sm font-bold text-[var(--nata-text)]">Riwayat Audit Aktivitas Admin</h2>
        </div>
        <div tabIndex={0} role="region" aria-label="Audit log admin NataGamestore" className="nata-table-wrap max-h-96">
          <table className="nata-table nata-table-stackable">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Admin</th>
                <th>Aksi</th>
                <th>Entitas</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {(data?.auditLogs ?? []).map((log: any) => (
                <tr key={log.id}>
                  <td data-label="Waktu" className="text-xs text-[var(--nata-muted)]">
                    {new Date(log.created_at).toLocaleString("id-ID", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </td>
                  <td data-label="Admin" className="text-xs font-semibold text-[var(--nata-text)]">
                    {log.admin_email || "-"}
                  </td>
                  <td data-label="Aksi" className="nata-mono text-xs text-[var(--nata-accent)]">
                    {log.action}
                  </td>
                  <td data-label="Entitas" className="text-xs text-[var(--nata-muted)]">
                    {log.entity_type}
                  </td>
                  <td data-label="IP" className="nata-mono text-xs text-[var(--nata-subtle)]">
                    {log.ip_address || "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </NataAdminShell>
  );
}
