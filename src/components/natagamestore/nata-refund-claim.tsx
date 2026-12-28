import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { claimNataRefund } from "@/lib/natagamestore/refund.functions";
import { formatIdr, resolveNataHref, type NataGuestOrderView } from "@/lib/natagamestore/types";
import { useNataShell } from "./nata-shell";

export function NataRefundClaim({ order, help, refresh }: {
  order: NataGuestOrderView;
  help: string | null;
  refresh: () => void;
}) {
  const { member } = useNataShell();
  const cache = useQueryClient();
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [credited, setCredited] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const sync = () => void cache.invalidateQueries({ queryKey: ["nata-member-state"] });
    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, [cache]);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function submit(action: "send" | "verify") {
    if (busy || credited) return;
    setBusy(true);
    setError("");
    const invoiceNumber = order.invoice_number;
    try {
      const result = await claimNataRefund({
        data: action === "send" ? { action, invoiceNumber } : { action, invoiceNumber, code, challenge },
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.state === "sent") {
        setChallenge(result.challenge);
        setCode("");
        setSeconds(60);
      } else {
        setCredited(true);
        refresh();
      }
    } catch {
      setError("Koneksi terputus. Muat ulang invoice untuk memastikan status refund.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nata-elevated-panel space-y-4 p-6" aria-labelledby="claim-heading">
      <h2 id="claim-heading" className="text-lg font-extrabold">
        {credited ? "Saldo bertambah" : "Klaim refund"} {formatIdr(order.payable_amount_idr)}
      </h2>
      {credited ? <p role="status">Refund sudah masuk ke saldo NataGamestore.</p> : (
        <>
          <p className="text-sm leading-relaxed text-[var(--nata-muted)]">
            Pembayaran diterima, tetapi pengiriman gagal. Dana dikembalikan ke saldo NataGamestore.
            Gunakan akun dengan nomor WhatsApp pesanan {order.guest_whatsapp_masked}.
          </p>
          {!member ? (
            <div className="nata-no-print space-y-2">
              <a href={resolveNataHref("/masuk")} target="_blank" rel="noopener noreferrer" className="nata-btn-primary">
                Masuk atau daftar
              </a>
              <p className="text-sm">Setelah masuk di tab baru, kembali ke invoice ini untuk meminta kode.</p>
            </div>
          ) : (
            <div className="nata-no-print space-y-3">
              <p className="text-sm">Akun penerima: <strong>{member.whatsappMasked}</strong></p>
              {challenge && (
                <form method="post" className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit("verify"); }}>
                  <label htmlFor="refund-otp" className="block text-sm font-bold">Kode WhatsApp</label>
                  <p id="refund-hint" className="text-sm" role="status">Masukkan 6 digit dalam 5 menit. Jangan bagikan kode kepada siapa pun.</p>
                  <input id="refund-otp" type="text" inputMode="numeric" autoComplete="one-time-code"
                    className="nata-input text-base tracking-widest" pattern="[0-9]{6}" required maxLength={6}
                    value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                    aria-describedby="refund-hint" />
                  <button type="submit" className="nata-btn-primary" disabled={busy || code.length !== 6}>
                    Verifikasi dan terima saldo
                  </button>
                </form>
              )}
              <button type="button" disabled={busy || seconds > 0} onClick={() => void submit("send")}
                className={challenge ? "nata-btn-secondary" : "nata-btn-primary"}>
                {busy ? "Memproses…" : seconds > 0 ? `Kirim ulang dalam ${seconds} detik` : challenge ? "Kirim ulang kode" : "Kirim kode WhatsApp"}
              </button>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-[var(--nata-bad-ink)]">{error}</p>}
          {help && <a href={help} target="_blank" rel="noopener noreferrer" className="nata-btn-secondary nata-no-print">Hubungi CS</a>}
        </>
      )}
    </section>
  );
}
