import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, FileSignature, ShieldCheck } from "@/components/icons/lucide-compat";
import { toast } from "sonner";

import {
  createStaffContract,
  listStaffContractsWorkspace,
  signStaffContract,
} from "@/lib/staff/staff-erp.functions";

const DEFAULT_PKWT_TEMPLATE = `## Perjanjian Kerja & Kerahasiaan Data (Ebrystore)

1. Pihak Kedua menyetujui tugas operasional sesuai deskripsi divisi pada portal \`staff.ebrystore.com\`.
2. Seluruh data pelanggan, transaksi escrow, dan kredensial internal dilindungi UU PDP No. 27 Tahun 2022.
3. Kompensasi gaji pokok, tunjangan, dan komisi order dibayarkan melalui EbryOS Payroll Engine beserta slip gaji digital resmi.`;

export function StaffContractsView() {
  const queryClient = useQueryClient();
  const fetchFn = useServerFn(listStaffContractsWorkspace);
  const createFn = useServerFn(createStaffContract);
  const signFn = useServerFn(signStaffContract);

  const [targetUserId, setTargetUserId] = useState("");
  const [contractType, setContractType] = useState<"pkwt" | "pkwtt" | "freelance" | "nda" | "sp">("pkwt");
  const [title, setTitle] = useState("Perjanjian Kerja Waktu Tertentu (PKWT) & NDA");
  const [body, setBody] = useState(DEFAULT_PKWT_TEMPLATE);
  const [typedSignature, setTypedSignature] = useState("");

  const { data, isPending } = useQuery({
    queryKey: ["staff-contracts-workspace"],
    queryFn: () => fetchFn(),
    staleTime: 15_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      createFn({
        data: { userId: targetUserId, contractType, title: title.trim(), bodyMarkdown: body.trim() },
      }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success(`Dokumen ${res.contract.contract_number} diterbitkan dengan sidik jari SHA-256.`);
      void queryClient.invalidateQueries({ queryKey: ["staff-contracts-workspace"] });
    },
  });

  const signMut = useMutation({
    mutationFn: (contractId: string) =>
      signFn({ data: { contractId, typedSignatureName: typedSignature.trim() } }),
    onSuccess: (res) => {
      if (!res.ok) return toast.error(res.error);
      toast.success("Kontrak berhasil ditandatangani secara digital (SHA-256 terverifikasi).");
      setTypedSignature("");
      void queryClient.invalidateQueries({ queryKey: ["staff-contracts-workspace"] });
    },
  });

  if (isPending || !data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-[var(--staff-surface)]" />;
  }

  return (
    <div className="space-y-5">
      <div className="staff-card p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6300] dark:text-[#C6F432]">
          EbrySign (ala Mekari Sign &amp; Documenso)
        </p>
        <h1 className="font-display text-xl font-bold">Kontrak Digital PKWT, NDA &amp; Segel SHA-256</h1>
      </div>

      {data.canManage ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="staff-card grid gap-3 p-5 lg:grid-cols-3"
        >
          <select
            required
            value={targetUserId}
            onChange={(e) => setTargetUserId(e.target.value)}
            className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
          >
            <option value="">Pilih karyawan penerima...</option>
            {(data.staffList as Array<{ user_id: string; full_name: string }>).map((s) => (
              <option key={s.user_id} value={s.user_id}>
                {s.full_name}
              </option>
            ))}
          </select>
          <select
            value={contractType}
            onChange={(e) => setContractType(e.target.value as typeof contractType)}
            className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
          >
            <option value="pkwt">Kontrak PKWT</option>
            <option value="pkwtt">Kontrak PKWTT</option>
            <option value="freelance">Perjanjian Freelance / Operator</option>
            <option value="nda">NDA Kerahasiaan Data</option>
            <option value="sp">Surat Peringatan (SP)</option>
          </select>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Judul dokumen"
            className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs"
          />
          <textarea
            required
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3 font-mono text-xs lg:col-span-3"
          />
          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={createMut.isPending}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#C6F432] px-5 text-xs font-semibold text-[#08090A]"
            >
              <FileSignature className="size-4" aria-hidden="true" />
              <span>Terbitkan &amp; Kirim untuk Tanda Tangan Digital</span>
            </button>
          </div>
        </form>
      ) : null}

      <div className="space-y-3">
        {(data.contracts as Array<{
          id: string;
          contract_number: string;
          contract_type: string;
          title: string;
          body_markdown: string;
          document_sha256: string;
          status: string;
          signed_at: string | null;
          signer_name: string | null;
          signature_hash: string | null;
        }>).map((c) => (
          <article key={c.id} className="staff-card space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-mono text-[11px] font-bold text-[#3B6300] dark:text-[#C6F432]">
                  {c.contract_number} · {c.contract_type.toUpperCase()}
                </p>
                <h2 className="font-display text-base font-bold">{c.title}</h2>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#C6F432]/25 px-3 py-1 text-[11px] font-bold text-[#2E4D00] dark:text-[#C6F432]">
                {c.status === "signed" ? <CheckCircle2 className="size-3.5" /> : null}
                <span>{c.status === "signed" ? "Ditandatangani" : "Menunggu Tanda Tangan"}</span>
              </span>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] p-3.5 font-sans text-xs leading-relaxed">
              {c.body_markdown}
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--staff-ink-muted)]">
              <span className="inline-flex items-center gap-1 font-mono">
                <ShieldCheck className="size-3.5 text-[#3B6300] dark:text-[#C6F432]" aria-hidden="true" />
                SHA-256: {c.document_sha256.slice(0, 24)}...
              </span>
              {c.status === "signed" ? (
                <span>
                  Ditandatangani oleh <strong>{c.signer_name}</strong> pada{" "}
                  {c.signed_at ? new Date(c.signed_at).toLocaleString("id-ID") : "-"}
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={typedSignature}
                    onChange={(e) => setTypedSignature(e.target.value)}
                    placeholder="Ketik nama lengkap sebagai tanda tangan..."
                    className="min-h-9 rounded-xl border border-[var(--staff-border)] bg-[var(--staff-surface)] px-3 text-xs text-[var(--staff-ink)]"
                  />
                  <button
                    type="button"
                    disabled={typedSignature.trim().length < 2 || signMut.isPending}
                    onClick={() => signMut.mutate(c.id)}
                    className="min-h-9 rounded-full bg-[#C6F432] px-4 text-xs font-semibold text-[#08090A] disabled:opacity-45"
                  >
                    Tanda Tangani Sekarang
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
