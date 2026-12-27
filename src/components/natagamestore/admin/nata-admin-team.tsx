import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, Loader2, Plus, ShieldCheck } from "@/components/icons/lucide-compat";
import { NATA_PERMISSION_DOMAINS } from "@/lib/natagamestore/admin-modules";
import { updateNataAdminPermissionsAction } from "@/lib/natagamestore/admin-suite-system.functions";
import {
  createNataAdminMember,
  listNataAdminTeamAndAudit,
  manageNataAdminMember,
} from "@/lib/natagamestore/admin.functions";
import { NataNativeDialog } from "../nata-shell";
import { NataAdminShell } from "./nata-admin-shell";
import {
  NataAdminBanner,
  NataAdminConfirmDialog,
  NataAdminField,
  NataAdminStateBlock,
  NataAdminStatusBadge,
} from "./nata-admin-ui";

export function NataAdminTeamView() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<"owner" | "operator">("operator");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [permBusyKey, setPermBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  // Confirm toggle active
  const [toggleTarget, setToggleTarget] = useState<{
    id: string;
    name: string;
    nextActive: boolean;
  } | null>(null);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<{ id: string; name: string; email: string } | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  const qc = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["nata-admin-team"],
    queryFn: () => listNataAdminTeamAndAudit(),
    staleTime: 20_000,
  });

  const isOwner = !data?.unauthenticated && !data?.forbidden && data?.currentRole === "owner";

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
        setMsg({ tone: "good", text: "Anggota admin baru berhasil dibuat." });
        await qc.invalidateQueries({ queryKey: ["nata-admin-team"] });
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal membuat akun admin baru." });
    } finally {
      setBusy(false);
    }
  };

  /**
   * Perbaikan logika RBAC granular:
   * Jika operator masih memakai `{ all: true }` (atau belum punya peta granular),
   * jabarkan seluruh domain menjadi `true` terlebih dahulu sebelum membalik 1 domain
   * agar menonaktifkan 1 modul tidak mencabut 7 modul lainnya.
   */
  const togglePerm = async (member: any, domainKey: string) => {
    setPermBusyKey(`${member.id}:${domainKey}`);
    setMsg(null);
    try {
      const raw =
        member.permissions_json && typeof member.permissions_json === "object"
          ? (member.permissions_json as Record<string, boolean>)
          : { all: true };

      const nextPerms: Record<string, boolean> = {};
      const hadAll = raw.all === true;
      for (const dom of NATA_PERMISSION_DOMAINS) {
        nextPerms[dom.key] = hadAll ? true : Boolean(raw[dom.key]);
      }
      nextPerms[domainKey] = !nextPerms[domainKey];

      const res = await updateNataAdminPermissionsAction({
        data: { memberId: member.id, permissions: nextPerms },
      });
      setMsg({ tone: res.ok ? "good" : "bad", text: res.ok ? res.message : res.error });
      if (res.ok) await qc.invalidateQueries({ queryKey: ["nata-admin-team"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal memperbarui hak akses operator." });
    } finally {
      setPermBusyKey(null);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await manageNataAdminMember({
        data: {
          memberId: toggleTarget.id,
          action: "toggle_active",
          isActive: toggleTarget.nextActive,
        },
      });
      setMsg({
        tone: res.ok ? "good" : "bad",
        text: res.ok
          ? toggleTarget.nextActive
            ? `Akun ${toggleTarget.name} diaktifkan kembali.`
            : `Akun ${toggleTarget.name} dinonaktifkan dan sesinya dicabut.`
          : res.error,
      });
      if (res.ok) await qc.invalidateQueries({ queryKey: ["nata-admin-team"] });
    } catch {
      setMsg({ tone: "bad", text: "Gagal mengubah status akun." });
    } finally {
      setBusy(false);
      setToggleTarget(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || newPassword.length < 10) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await manageNataAdminMember({
        data: {
          memberId: resetTarget.id,
          action: "reset_password",
          newPassword,
        },
      });
      if (res.ok) {
        setMsg({
          tone: "good",
          text: `Kata sandi ${resetTarget.name} berhasil direset dan semua sesi aktifnya dicabut.`,
        });
        setResetTarget(null);
        setNewPassword("");
        await qc.invalidateQueries({ queryKey: ["nata-admin-team"] });
      } else {
        setMsg({ tone: "bad", text: res.error });
      }
    } catch {
      setMsg({ tone: "bad", text: "Gagal mereset kata sandi akun." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <NataAdminShell
      activeNav="team"
      title="Karyawan & Batas Akses (RBAC)"
      subtitle="Kelola akun Owner dan Operator khusus NataGamestore lengkap dengan izin granular per domain modul."
    >
      {msg ? (
        <NataAdminBanner tone={msg.tone} onDismiss={() => setMsg(null)}>
          {msg.text}
        </NataAdminBanner>
      ) : null}

      {isLoading ? (
        <NataAdminStateBlock kind="loading" title="Memuat daftar tim admin & audit log..." />
      ) : isError ? (
        <NataAdminStateBlock
          kind="error"
          title="Gagal memuat data tim admin"
          action={
            <button type="button" onClick={() => void refetch()} className="nata-btn-secondary !text-xs">
              Muat Ulang
            </button>
          }
        />
      ) : data?.unauthenticated || data?.forbidden ? (
        <NataAdminStateBlock
          kind="forbidden"
          title="Hanya Owner yang dapat mengelola tim"
          description="Akun Operator tidak dapat melihat atau mengubah daftar admin maupun log alamat IP."
        />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-12">
            {isOwner ? (
              <form onSubmit={handleCreate} className="nata-card space-y-3 p-5 lg:col-span-4">
                <h2 className="text-sm font-extrabold">Tambah Admin / Staf CS</h2>
                <NataAdminField label="Nama Lengkap" required>
                  {({ id }) => (
                    <input
                      id={id}
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="nata-input !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Email" required>
                  {({ id }) => (
                    <input
                      id={id}
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="nata-input !text-xs"
                    />
                  )}
                </NataAdminField>
                <NataAdminField label="Peran">
                  {({ id }) => (
                    <select
                      id={id}
                      value={role}
                      onChange={(e) => setRole(e.target.value as any)}
                      className="nata-input !text-xs"
                    >
                      <option value="operator">Operator (Izin Granular Bisa Diatur)</option>
                      <option value="owner">Owner (Akses Penuh 40 Modul)</option>
                    </select>
                  )}
                </NataAdminField>
                <NataAdminField label="Kata Sandi (min. 10 karakter)" required>
                  {({ id }) => (
                    <input
                      id={id}
                      type="password"
                      required
                      minLength={10}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="nata-input !text-xs"
                    />
                  )}
                </NataAdminField>
                <button type="submit" disabled={busy} className="nata-btn-primary w-full !text-xs">
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Plus className="h-4 w-4" aria-hidden />
                  )}
                  Buat Akun Admin
                </button>
              </form>
            ) : null}

            <div className={`space-y-3 ${isOwner ? "lg:col-span-8" : "lg:col-span-12"}`}>
              <h2 className="text-sm font-extrabold">Daftar Akun & Hak Akses Granular</h2>
              <div className="space-y-3">
                {(data?.members ?? []).map((m: any) => {
                  const perms: Record<string, boolean> =
                    m.permissions_json && typeof m.permissions_json === "object"
                      ? m.permissions_json
                      : { all: true };
                  return (
                    <div key={m.id} className="nata-card space-y-3 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[var(--nata-text)]">
                              {m.full_name}
                            </span>
                            <NataAdminStatusBadge
                              label={m.role === "owner" ? "Owner" : "Operator"}
                              tone={m.role === "owner" ? "warning" : "neutral"}
                            />
                            <NataAdminStatusBadge
                              label={m.is_active ? "Aktif" : "Nonaktif"}
                              tone={m.is_active ? "good" : "bad"}
                            />
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--nata-muted)]">{m.email}</div>
                        </div>

                        {isOwner ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget({ id: m.id, name: m.full_name, email: m.email });
                                setNewPassword("");
                                setShowNewPassword(false);
                              }}
                              className="nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                            >
                              <KeyRound className="h-3.5 w-3.5" aria-hidden />
                              Reset Sandi
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setToggleTarget({
                                  id: m.id,
                                  name: m.full_name,
                                  nextActive: !m.is_active,
                                })
                              }
                              className={
                                m.is_active
                                  ? "nata-btn-danger !min-h-10 !px-3 !py-1.5 !text-xs"
                                  : "nata-btn-secondary !min-h-10 !px-3 !py-1.5 !text-xs"
                              }
                            >
                              {m.is_active ? "Nonaktifkan" : "Aktifkan"}
                            </button>
                          </div>
                        ) : null}
                      </div>

                      {isOwner && m.role !== "owner" ? (
                        <div className="grid gap-1.5 border-t border-[var(--nata-border)] pt-3 sm:grid-cols-2">
                          {NATA_PERMISSION_DOMAINS.map((dom) => {
                            const checked = perms.all === true || perms[dom.key] === true;
                            const isToggling = permBusyKey === `${m.id}:${dom.key}`;
                            return (
                              <label
                                key={dom.key}
                                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-[var(--nata-border)] bg-[var(--nata-surface-2)] px-3 py-1.5 text-xs font-semibold"
                              >
                                <input
                                  type="checkbox"
                                  disabled={Boolean(permBusyKey)}
                                  checked={checked}
                                  onChange={() => void togglePerm(m, dom.key)}
                                  className="h-4 w-4 accent-[var(--nata-accent)]"
                                />
                                <span className="min-w-0 flex-1">{dom.label}</span>
                                {isToggling ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--nata-accent)]" aria-hidden />
                                ) : null}
                              </label>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--nata-accent)]" aria-hidden />
              <h2 className="text-sm font-extrabold">Riwayat Audit Aktivitas Admin</h2>
            </div>
            <div
              tabIndex={0}
              role="region"
              aria-label="Audit log admin NataGamestore"
              className="nata-table-wrap max-h-96"
            >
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
                  {(data?.auditLogs ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center text-xs text-[var(--nata-muted)]">
                        Belum ada catatan audit aktivitas.
                      </td>
                    </tr>
                  ) : (
                    (data?.auditLogs ?? []).map((log: any) => (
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
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <NataAdminConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.nextActive
            ? `Aktifkan Akun ${toggleTarget?.name ?? ""}?`
            : `Nonaktifkan Akun ${toggleTarget?.name ?? ""}?`
        }
        description={
          toggleTarget?.nextActive
            ? "Anggota tim ini akan dapat kembali masuk ke panel admin sesuai hak aksesnya."
            : "Seluruh sesi aktif anggota tim ini akan langsung dicabut dan akun tidak bisa login lagi."
        }
        confirmLabel={toggleTarget?.nextActive ? "Ya, Aktifkan" : "Ya, Nonaktifkan"}
        danger={!toggleTarget?.nextActive}
        busy={busy}
        onCancel={() => setToggleTarget(null)}
        onConfirm={handleConfirmToggleActive}
      />

      <NataNativeDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Kata Sandi: ${resetTarget?.name ?? ""}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <p className="text-xs text-[var(--nata-muted)]">
            Mengganti kata sandi untuk <strong>{resetTarget?.email}</strong> akan otomatis mencabut semua sesi login aktifnya.
          </p>
          <NataAdminField label="Kata Sandi Baru (min. 10 karakter)" required>
            {({ id }) => (
              <div className="relative">
                <input
                  id={id}
                  type={showNewPassword ? "text" : "password"}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="nata-input !pr-12 !text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label={showNewPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  aria-pressed={showNewPassword}
                  className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--nata-muted)] hover:text-[var(--nata-text)]"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden />
                  )}
                </button>
              </div>
            )}
          </NataAdminField>
          <div className="flex justify-end gap-2 border-t border-[var(--nata-border)] pt-3">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="nata-btn-secondary !text-xs"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy || newPassword.length < 10}
              className="nata-btn-primary !text-xs"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Simpan Kata Sandi Baru
            </button>
          </div>
        </form>
      </NataNativeDialog>
    </NataAdminShell>
  );
}
