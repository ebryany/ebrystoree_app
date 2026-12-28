import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const invoiceNumber = z.string().trim().toUpperCase().regex(/^NATA-[0-9A-Z-]{1,35}$/);
const claim = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), invoiceNumber }).strict(),
  z.object({
    action: z.literal("verify"), invoiceNumber,
    challenge: z.string().uuid(), code: z.string().regex(/^\d{6}$/),
  }).strict(),
]);

export const claimNataRefund = createServerFn({ method: "POST" })
  .validator((input: unknown) => claim.parse(input))
  .handler(async ({ data }) => {
    const [{ readCurrentNataMember }, { checkNataRateLimit, getNataClientIp }, { supabaseAdmin },
      { createHmac, randomInt, randomUUID }] = await Promise.all([
      import("./member.server"), import("./auth.server"), import("@/integrations/supabase/client.server"),
      import("node:crypto"),
    ]);
    const fail = (error: string) => ({ ok: false as const, error });
    const member = await readCurrentNataMember();
    if (!member) return fail("Masuk dengan nomor WhatsApp yang dipakai saat memesan.");
    const send = data.action === "send";
    if (!(await checkNataRateLimit("refund.ip", getNataClientIp() ?? "anon", 40, 900)) ||
        !(await checkNataRateLimit(`refund.${data.action}`, member.id, send ? 4 : 15, 900))) {
      return fail("Terlalu banyak permintaan. Coba lagi dalam 15 menit.");
    }
    const db = supabaseAdmin as any;
    const { data: order } = await db.from("nata_orders")
      .select("id,invoice_number,guest_whatsapp,guest_email,game_name,product_name,target_combined,payable_amount_idr")
      .eq("invoice_number", data.invoiceNumber).eq("wallet_refund_state", "claimable")
      .eq("guest_whatsapp", member.whatsapp).is("member_id", null).maybeSingle();
    if (!order) return fail("Periksa status invoice dan pastikan nomor WhatsApp akun sama dengan nomor pesanan.");

    // Bind the code to this browser's challenge, order and recipient. No OTP in storage or logs.
    const challenge = data.action === "send" ? randomUUID() : data.challenge;
    const code = data.action === "send" ? String(randomInt(1_000_000)).padStart(6, "0") : data.code;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) return fail("Layanan verifikasi belum tersedia.");
    const digest = createHmac("sha256", key)
      .update(`nata-refund:v1:${order.id}:${member.id}:${challenge}:${code}`).digest("hex");
    const { data: result, error } = await db.rpc("nata_guest_refund_otp", {
      p_order: order.id, p_member: member.id, p_action: data.action, p_digest: digest,
    });
    if (error || result === "unavailable") return fail("Refund belum bisa diproses. Periksa invoice atau hubungi CS.");
    if (result === "cooldown") return fail("Tunggu satu menit sebelum meminta kode baru.");
    if (result === "expired") return fail("Kode kedaluwarsa atau batas percobaan tercapai. Minta kode baru.");
    if (result === "invalid") return fail("Kode tidak cocok. Periksa pesan WhatsApp terbaru.");
    if (send && result === "send") {
      const { sendNataWhatsAppMessage } = await import("./whatsapp.server");
      const sent = await sendNataWhatsAppMessage({
        phone: order.guest_whatsapp, eventKey: "refund_otp", orderInvoice: order.invoice_number,
        message: `Kode klaim refund NataGamestore ${order.invoice_number}: ${code}. Berlaku 5 menit. Masukkan hanya di invoice Anda. Jangan berikan kepada siapa pun, termasuk CS.`,
      });
      if (!sent.ok) return fail("Kode gagal dikirim. Hak refund tetap tersimpan. Coba lagi dalam satu menit atau hubungi CS.");
      return { ok: true as const, state: "sent" as const, challenge };
    }
    if (!send && result === "credited") {
      void import("./whatsapp.server").then(({ dispatchNataOrderEventNotifications }) =>
        dispatchNataOrderEventNotifications({ eventKey: "refund_completed", order })).catch(() => {});
      return { ok: true as const, state: "credited" as const };
    }
    return fail("Periksa kembali status invoice.");
  });
