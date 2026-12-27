import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptSecret, encryptionReady } from "./crypto.server";
import { DIGIFLAZZ_WEBHOOK_PUBLIC_PATH, classifyDigiflazzRc, getPriceListCooldownRemainingSeconds, isWithinDigiflazzStatusWindow } from "./digiflazz";
import { PORTAL_HOSTS } from "./portal-domains";
import { clearServerCache } from "./server-cache.server";
import {
  createDigiflazzClient,
  DigiflazzApiError,
  digiflazzWebhookPayloadSchema,
  sha256Hex,
  verifyDigiflazzWebhookSignature,
} from "./digiflazz.server";

const credentialsRowSchema = z.object({
  enabled: z.boolean(),
  paused: z.boolean(),
  mode: z.enum(["sandbox", "production"]),
  username: z.string().nullable(),
  dev_key_enc: z.string().nullable(),
  prod_key_enc: z.string().nullable(),
  webhook_secret_enc: z.string().nullable(),
  has_dev_key: z.boolean(),
  has_prod_key: z.boolean(),
  has_webhook_secret: z.boolean(),
  key_updated_at: z.string().nullable(),
  generation: z.string().uuid(),
  auto_refund_on_permanent_fail: z.boolean(),
  storefront_path: z.string(),
  last_catalog_synced_at: z.string().nullable(),
  last_deposit_idr: z.coerce.number().nullable().optional(),
  last_deposit_checked_at: z.string().nullable().optional(),
  auto_sync_enabled: z.boolean().optional(),
  fallback_mdr_customer_bearer: z.boolean().optional(),
  deposit_alert_threshold_idr: z.coerce.number().optional(),
  deposit_critical_floor_idr: z.coerce.number().optional(),
});

export type DigiflazzCredentialsRow = z.infer<typeof credentialsRowSchema>;

const pendingReconcileSchema = z.object({
  escalated_overdue: z.number().int().nonnegative(),
  items: z.array(
    z.object({
      id: z.string().uuid(),
      order_id: z.string().uuid(),
      ref_id: z.string(),
      buyer_sku_code: z.string(),
      customer_no: z.string(),
      max_cost_idr: z.string(),
      dispatched_at: z.string(),
      last_polled_at: z.string().nullable(),
      retry_count: z.number().int().nonnegative(),
    }),
  ),
});

function adminDb() {
  return supabaseAdmin as any;
}

export async function readDigiflazzCredentials(): Promise<DigiflazzCredentialsRow | null> {
  const { data, error } = await adminDb().rpc("digiflazz_read_credentials");
  if (error || !data) return null;
  const parsed = credentialsRowSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * Muat klien Digiflazz aktif berdasarkan `mode` (`sandbox` -> `dev_key`, `production` -> `prod_key`).
 * Fail-closed bila kunci enkripsi belum siap, koneksi nonaktif, atau ciphertext gagal didekripsi.
 */
export async function configuredDigiflazzClient(opts?: {
  forceSandboxKey?: boolean;
  allowWhileDisabled?: boolean;
}) {
  if (!encryptionReady()) return null;
  const creds = await readDigiflazzCredentials();
  if (!creds || !creds.username) return null;
  if (!opts?.allowWhileDisabled && !creds.enabled) return null;

  const useSandbox = opts?.forceSandboxKey ? true : creds.mode === "sandbox";
  const cipher = useSandbox ? creds.dev_key_enc : creds.prod_key_enc;
  if (!cipher) return null;

  const plainKey = decryptSecret(cipher);
  if (!plainKey || plainKey !== plainKey.trim() || /\s/.test(plainKey)) return null;

  return {
    client: createDigiflazzClient({
      username: creds.username,
      apiKey: plainKey,
      mode: useSandbox ? "sandbox" : "production",
    }),
    creds,
    mode: useSandbox ? ("sandbox" as const) : ("production" as const),
  };
}

/** Muat Webhook Secret terdekripsi (fail-closed -> `null` bila belum diatur atau rusak). */
export async function readDigiflazzWebhookSecret(): Promise<string | null> {
  if (!encryptionReady()) return null;
  const creds = await readDigiflazzCredentials();
  if (!creds?.webhook_secret_enc) return null;
  const secret = decryptSecret(creds.webhook_secret_enc);
  return secret && secret.trim().length >= 8 ? secret.trim() : null;
}

export async function allowDigiflazzRateLimit(
  kind: "balance" | "pricelist" | "sandbox" | "pln_inquiry" | "worker",
  subject = "platform-digiflazz",
): Promise<boolean> {
  const config: Record<typeof kind, { limit: number; windowSeconds: number }> = {
    balance: { limit: 4, windowSeconds: 60 },
    pricelist: { limit: 1, windowSeconds: 305 },
    sandbox: { limit: 10, windowSeconds: 60 },
    pln_inquiry: { limit: 6, windowSeconds: 60 },
    worker: { limit: 1, windowSeconds: 50 },
  };
  const { limit, windowSeconds } = config[kind];
  const { data, error } = await adminDb().rpc("check_rate_limit", {
    _bucket: `supplier.digiflazz.${kind}`,
    _subject: subject,
    _limit: limit,
    _window_seconds: windowSeconds,
  });
  if (error) return false;
  return Boolean((data as { allowed?: boolean } | null)?.allowed);
}

/**
 * Kirim notifikasi operasional ke Owner/Super Admin (Notifikasi in-app + WhatsApp OpenWA bila aktif).
 * Non-blocking dan fail-safe: kegagalan WA tidak pernah menggagalkan sinkronisasi atau transaksi.
 */
export async function sendDigiflazzOwnerOperationalAlert(title: string, message: string): Promise<void> {
  if (process.env.VITEST) return;
  try {
    const sb = adminDb();
    const { data: roleRows } = await sb
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin")
      .limit(5);
    const adminIds: string[] = Array.from(
      new Set((Array.isArray(roleRows) ? roleRows : []).map((r: any) => String(r.user_id)).filter(Boolean)),
    );
    if (adminIds.length === 0) return;

    // 1. Notifikasi in-app admin
    const notifRows = adminIds.map((uid) => ({
      recipient_id: uid,
      type: "system",
      title: title.slice(0, 120),
      message: message.slice(0, 500),
      related_type: "system",
      related_id: null,
      action_url: "/admin/settings/digiflazz",
      metadata: {
        recipient_role: "admin",
        target_url: "/admin/settings/digiflazz",
        source: "digiflazz_anti_boncos",
      },
    }));
    await sb.from("notifications").insert(notifRows);

    // 2. WhatsApp ke nomor super_admin bila OpenWA aktif
    const { data: profiles } = await sb
      .from("profiles")
      .select("id, phone")
      .in("id", adminIds);
    const phones = (Array.isArray(profiles) ? profiles : [])
      .map((p: any) => (typeof p.phone === "string" ? p.phone.trim() : ""))
      .filter(Boolean);
    if (phones.length === 0) return;

    const [{ loadWaGatewayConfig }, { readOpenWaRuntimeEnv, sendOpenWaText }, { normalizeWhatsAppDigits, toOpenWaChatId }] =
      await Promise.all([
        import("./wa-dispatch.server"),
        import("./openwa.server"),
        import("./whatsapp-openwa.shared"),
      ]);
    const waCfg = await loadWaGatewayConfig();
    if (!waCfg?.enabled) return;
    const envCfg = readOpenWaRuntimeEnv();
    if (!envCfg) return;

    const waText = `[EBRYSTORE · DIGIFLAZZ ALERT]\n*${title}*\n\n${message}\n\nKelola: https://${PORTAL_HOSTS.admin}/admin/settings/digiflazz?tab=proteksi`;
    for (const rawPhone of phones.slice(0, 3)) {
      const digits = normalizeWhatsAppDigits(rawPhone);
      if (!digits) continue;
      await sendOpenWaText(envCfg, {
        chatId: toOpenWaChatId(digits),
        text: waText,
      }).catch(() => {});
    }
  } catch {
    // Alert bersifat best-effort, jangan lempar ke pemanggil
  }
}

/** Cek ambang deposit Digiflazz dan kirim alert WA/Admin maksimal 1x per 2 jam bila menipis. */
export async function maybeNotifyDigiflazzLowDeposit(): Promise<void> {
  if (process.env.VITEST) return;
  try {
    const { data, error } = await adminDb().rpc("digiflazz_check_and_mark_deposit_alert", {
      _cooldown_minutes: 120,
    });
    if (error || !data || typeof data !== "object") return;
    const row = data as {
      should_alert?: boolean;
      deposit_idr?: number | string;
      threshold_idr?: number | string;
      critical_floor_idr?: number | string;
      is_critical?: boolean;
    };
    if (!row.should_alert) return;

    const deposit = Number(row.deposit_idr ?? 0);
    const threshold = Number(row.threshold_idr ?? 0);
    const criticalFloor = Number(row.critical_floor_idr ?? 0);
    const title = row.is_critical
      ? "KRITIS: Saldo Deposit Digiflazz di Bawah Batas Aman"
      : "Peringatan: Saldo Deposit Digiflazz Menipis";
    const body = row.is_critical
      ? `Saldo Digiflazz tersisa Rp${deposit.toLocaleString("id-ID")} (di bawah batas kritis Rp${criticalFloor.toLocaleString("id-ID")}). Checkout /terasppob otomatis dilindungi oleh Pre-Checkout Deposit Guard sampai Anda mengisi deposit.`
      : `Saldo Digiflazz tersisa Rp${deposit.toLocaleString("id-ID")} (ambang peringatan Rp${threshold.toLocaleString("id-ID")}). Segera top-up deposit sebelum pencairan H+1 ShopeePay agar transaksi tetap lancar.`;
    await sendDigiflazzOwnerOperationalAlert(title, body);
  } catch {
    // Abaikan kegagalan alert
  }
}

/** Sinkronisasi penuh daftar harga Prabayar dengan proteksi cooldown 5 menit (`rc: 83`). */
export async function syncDigiflazzPrepaidCatalog(
  actorId: string | null,
  opts?: { source?: "manual" | "cron" },
) {
  const conn = await configuredDigiflazzClient();
  if (!conn) {
    return { ok: false as const, error: "Koneksi Digiflazz belum aktif atau API key belum valid." };
  }
  if (opts?.source === "cron" && conn.creds.auto_sync_enabled === false) {
    return {
      ok: true as const,
      skipped: true as const,
      syncedCount: 0,
      repricedCount: 0,
      prunedCount: 0,
      prunedOfferingsCount: 0,
      deactivatedCount: 0,
      spikeHeldCount: 0,
    };
  }
  const cooldown = getPriceListCooldownRemainingSeconds(conn.creds.last_catalog_synced_at);
  if (cooldown > 0) {
    return {
      ok: false as const,
      error: `Sinkronisasi price-list dibatasi 1x tiap 5 menit oleh Digiflazz. Coba lagi dalam ${cooldown} detik.`,
      cooldownSeconds: cooldown,
    };
  }
  if (!(await allowDigiflazzRateLimit("pricelist"))) {
    return {
      ok: false as const,
      error: "Batas sinkronisasi price-list tercapai. Tunggu beberapa menit sebelum mencoba lagi.",
    };
  }

  let items;
  try {
    items = await conn.client.fetchPrepaidPriceList();
  } catch (err) {
    if (err instanceof DigiflazzApiError) {
      if (err.code === "rate_limited") {
        return {
          ok: false as const,
          error: "Digiflazz menolak permintaan (rc 83: batas 1x per 5 menit). Tunggu 5 menit lalu coba lagi.",
        };
      }
      if (err.rc === "45") {
        return {
          ok: false as const,
          error: "IP server belum terdaftar di Whitelist Digiflazz (rc 45).",
        };
      }
      if (err.rc === "41" || err.rc === "42") {
        return {
          ok: false as const,
          error: "Username atau API Key Digiflazz tidak cocok (rc 41/42).",
        };
      }
    }
    return {
      ok: false as const,
      error: "Gagal mengambil daftar harga dari Digiflazz. Periksa koneksi atau status provider.",
    };
  }

  const normalized = items.map((item) => ({
    buyer_sku_code: item.buyer_sku_code.trim(),
    product_name: item.product_name.trim(),
    category: item.category.trim(),
    brand: item.brand.trim(),
    type: item.type.trim() || "Umum",
    seller_name: item.seller_name?.trim() || null,
    price_idr: Math.round(item.price),
    buyer_product_status: Boolean(item.buyer_product_status),
    seller_product_status: Boolean(item.seller_product_status),
    unlimited_stock: Boolean(item.unlimited_stock),
    stock: Math.max(0, Math.round(item.stock)),
    multi: Boolean(item.multi),
    start_cut_off: item.start_cut_off?.trim() ?? "",
    end_cut_off: item.end_cut_off?.trim() ?? "",
    description: item.desc?.trim() ?? "",
  }));

  const { data, error } = await adminDb().rpc("digiflazz_save_catalog_snapshot", {
    _actor_id: actorId,
    _items: normalized,
  });
  if (error) {
    return { ok: false as const, error: "Snapshot katalog gagal disimpan ke database." };
  }

  // Salin juga snapshot produk mentah Digiflazz ke cache katalog mandiri NataGamestore
  // agar NataGamestore (termasuk E-Money/E-Wallet) tidak bergantung pada kurasi Admin Ebrystore.
  if (!process.env.VITEST && normalized.length > 0) {
    try {
      const { mirrorDigiflazzItemsToNataCatalogCache } = await import(
        "./natagamestore/digiflazz.server"
      );
      await mirrorDigiflazzItemsToNataCatalogCache(normalized);
    } catch {
      // Best-effort agar sinkronisasi utama Ebrystore tidak pernah terganggu
    }
  }

  clearServerCache("terasppob");
  clearServerCache("nata-dfz");

  const summary = z
    .object({
      synced_count: z.number().int().nonnegative(),
      repriced_count: z.number().int().nonnegative(),
      pruned_count: z.number().int().nonnegative().optional(),
      pruned_offerings_count: z.number().int().nonnegative().optional(),
      deactivated_count: z.number().int().nonnegative().optional(),
      spike_held_count: z.number().int().nonnegative().optional(),
      spike_skus: z
        .array(
          z.object({
            sku: z.string(),
            name: z.string(),
            prev: z.coerce.number(),
            curr: z.coerce.number(),
            pct: z.coerce.number(),
          }),
        )
        .optional(),
    })
    .safeParse(data);

  const spikeHeldCount = summary.data?.spike_held_count ?? 0;
  const spikeSkus = summary.data?.spike_skus ?? [];

  if (spikeHeldCount > 0 && !process.env.VITEST) {
    const sampleLines = spikeSkus
      .slice(0, 5)
      .map(
        (s) =>
          `- ${s.sku} (${s.name}): Rp${Math.round(s.prev).toLocaleString("id-ID")} -> Rp${Math.round(s.curr).toLocaleString("id-ID")} (+${s.pct}%)`,
      )
      .join("\n");
    void sendDigiflazzOwnerOperationalAlert(
      `Price Spike Guard: ${spikeHeldCount} SKU Ditahan Sementara`,
      `Terdeteksi lonjakan modal Digiflazz mendadak saat sinkronisasi. SKU berikut ditahan otomatis agar tidak boncos:\n${sampleLines}\n\nTinjau & lepas tahanan di Tab Proteksi Anti-Boncos.`,
    );
  }

  // Pada cron auto-sync, ikut perbarui cek saldo bila > 18 menit agar Pre-Checkout Deposit Guard akurat
  if (opts?.source === "cron" && !process.env.VITEST) {
    const lastCheckMs = conn.creds.last_deposit_checked_at
      ? Date.parse(conn.creds.last_deposit_checked_at)
      : 0;
    if (!Number.isFinite(lastCheckMs) || Date.now() - lastCheckMs > 18 * 60_000) {
      try {
        const { depositIdr } = await conn.client.checkBalance();
        await adminDb().rpc("digiflazz_record_deposit", {
          _actor_id: null,
          _deposit_idr: depositIdr,
        });
        clearServerCache("terasppob");
        clearServerCache("nata-dfz");
      } catch {
        // Jangan gagalkan cron sync bila cek saldo sementara gagal
      }
    }
    void maybeNotifyDigiflazzLowDeposit();
  }

  return {
    ok: true as const,
    skipped: false as const,
    syncedCount: summary.data?.synced_count ?? normalized.length,
    repricedCount: summary.data?.repriced_count ?? 0,
    prunedCount: summary.data?.pruned_count ?? 0,
    prunedOfferingsCount: summary.data?.pruned_offerings_count ?? 0,
    deactivatedCount: summary.data?.deactivated_count ?? 0,
    spikeHeldCount,
  };
}

/** Pemrosesan Webhook Digiflazz secara fail-closed + idempoten. */
export async function processDigiflazzWebhook(params: {
  rawBody: Buffer;
  signatureHeader: string | null;
  eventHeader: string | null;
}) {
  const secret = await readDigiflazzWebhookSecret();
  if (!secret) {
    return { httpStatus: 503 as const, body: { ok: false, error: "not configured" } };
  }

  const payloadHash = sha256Hex(params.rawBody);
  const eventType = (params.eventHeader ?? "unknown").trim().toLowerCase().slice(0, 32) || "unknown";

  const sigCheck = verifyDigiflazzWebhookSignature({
    rawBody: params.rawBody,
    headerSignature: params.signatureHeader,
    secret,
  });

  if (!sigCheck.ok) {
    await adminDb().rpc("digiflazz_record_webhook_event", {
      _dedup_key: `invalid:${payloadHash}:${Date.now()}`,
      _event_type: eventType,
      _ref_id: null,
      _provider_rc: null,
      _provider_status: null,
      _signature_valid: false,
      _payload_hash: payloadHash,
      _payload_summary: { reason: sigCheck.reason },
      _processing_status: "error",
      _error_message: sigCheck.reason,
    });
    return {
      httpStatus: 401 as const,
      reason: sigCheck.reason,
      body: { ok: false, error: "invalid signature" },
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(params.rawBody.toString("utf8"));
  } catch {
    return { httpStatus: 400 as const, body: { ok: false, error: "invalid json" } };
  }

  const parsedPayload = digiflazzWebhookPayloadSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    return { httpStatus: 400 as const, body: { ok: false, error: "invalid payload" } };
  }

  const tx = parsedPayload.data.data;
  const dedupKey = `${eventType}:${tx.ref_id}:${tx.rc}:${tx.status}:${payloadHash.slice(0, 16)}`;

  const summary = {
    ref_id: tx.ref_id,
    buyer_sku_code: tx.buyer_sku_code,
    status: tx.status,
    rc: tx.rc,
    message: tx.message,
    has_sn: Boolean(tx.sn && tx.sn.trim()),
    price: tx.price ?? null,
    buyer_last_saldo: tx.buyer_last_saldo ?? null,
  };

  const { data: recData, error: recErr } = await adminDb().rpc("digiflazz_record_webhook_event", {
    _dedup_key: dedupKey,
    _event_type: eventType,
    _ref_id: tx.ref_id,
    _provider_rc: tx.rc || null,
    _provider_status: tx.status || null,
    _signature_valid: true,
    _payload_hash: payloadHash,
    _payload_summary: summary,
    _processing_status: "received",
    _error_message: null,
  });

  if (recErr) {
    return { httpStatus: 503 as const, body: { ok: false, error: "record failed" } };
  }
  const rec = recData as { inserted?: boolean; duplicate?: boolean; id?: string } | null;
  if (rec?.duplicate) {
    return { httpStatus: 200 as const, body: { ok: true, duplicate: true } };
  }

  const outcome = classifyDigiflazzRc(tx.rc, tx.status);

  // Rute real-time untuk transaksi white-label NataGamestore (`ref_id` berawalan `NATA-`)
  if (tx.ref_id.startsWith("NATA-")) {
    const { applyNataDigiflazzWebhookUpdate } = await import("./natagamestore/digiflazz.server");
    const nataRes = await applyNataDigiflazzWebhookUpdate(tx);
    if (rec?.id) {
      await adminDb().rpc("digiflazz_finish_webhook_event", {
        _event_id: rec.id,
        _processing_status: nataRes.matched ? "processed" : "ignored",
        _error_message: null,
      });
    }
    if (typeof tx.buyer_last_saldo === "number" && !process.env.VITEST) {
      void maybeNotifyDigiflazzLowDeposit();
    }
    return {
      httpStatus: 200 as const,
      body: { ok: true, outcome, target: "natagamestore", result: nataRes },
    };
  }

  const { data: applyData, error: applyErr } = await adminDb().rpc(
    "digiflazz_apply_provider_update",
    {
      _ref_id: tx.ref_id,
      _outcome: outcome,
      _provider_status: tx.status || null,
      _provider_rc: tx.rc || null,
      _provider_message: tx.message || null,
      _provider_sn: tx.sn || null,
      _actual_cost_idr: typeof tx.price === "number" ? Math.round(tx.price) : null,
      _buyer_last_saldo:
        typeof tx.buyer_last_saldo === "number" ? Math.round(tx.buyer_last_saldo) : null,
      _source: "webhook",
    },
  );

  if (rec?.id) {
    const target = (applyData as { target?: string } | null)?.target;
    await adminDb().rpc("digiflazz_finish_webhook_event", {
      _event_id: rec.id,
      _processing_status: applyErr ? "error" : target === "none" ? "ignored" : "processed",
      _error_message: applyErr ? "apply_provider_update_failed" : null,
    });
  }

  if (applyErr) {
    console.error("[digiflazz-webhook] apply_provider_update failed:", {
      refId: tx.ref_id,
      outcome,
      code: applyErr.code,
      message: applyErr.message,
    });
    return { httpStatus: 503 as const, body: { ok: false, error: "processing failed" } };
  }

  if (typeof tx.buyer_last_saldo === "number" && !process.env.VITEST) {
    void maybeNotifyDigiflazzLowDeposit();
  }

  const transitioned = Boolean(
    (applyData as { transitioned_to_succeeded?: boolean } | null)?.transitioned_to_succeeded,
  );
  if (transitioned && !process.env.VITEST) {
    void import("./wa-dispatch.server")
      .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
      .catch(() => {});
  }

  return {
    httpStatus: 200 as const,
    body: { ok: true, outcome, result: applyData ?? null },
  };
}

const claimedJobSchema = z.object({
  id: z.string().uuid(),
  order_id: z.string().uuid(),
  ref_id: z.string(),
  buyer_sku_code: z.string(),
  customer_no: z.string(),
  max_cost_idr: z.string(),
  selling_price_idr: z.string(),
  dispatched_at: z.string(),
});

/**
 * Picu fulfillment otomatis ke Digiflazz segera setelah pesanan PPOB terkonfirmasi lunas
 * (Saldo penuh, QRIS gateway, atau transfer manual terverifikasi admin).
 * Aman dipanggil untuk semua order: langsung skip bila order bukan PPOB atau bukan `queued`.
 */
export async function triggerDigiflazzFulfillmentForOrder(target: {
  orderId?: string | null;
  paymentId?: string | null;
}) {
  let orderId = target.orderId ?? null;
  if (!orderId && target.paymentId) {
    const { data: pay } = await adminDb()
      .from("payments")
      .select("order_id")
      .eq("id", target.paymentId)
      .maybeSingle();
    orderId = (pay?.order_id as string | null) ?? null;
  }
  if (!orderId) return { status: "skipped" as const };

  const conn = await configuredDigiflazzClient();
  if (!conn || conn.creds.paused) {
    return { status: "disabled" as const };
  }

  const { data: claimedRaw, error: claimErr } = await adminDb().rpc(
    "digiflazz_claim_job_for_dispatch",
    { _order_id: orderId },
  );
  if (claimErr || !claimedRaw) {
    return { status: "skipped" as const };
  }
  const claimed = claimedJobSchema.safeParse(claimedRaw);
  if (!claimed.success) {
    return { status: "skipped" as const };
  }

  const job = claimed.data;
  const cbUrl = `https://${PORTAL_HOSTS.app}${DIGIFLAZZ_WEBHOOK_PUBLIC_PATH}`;

  try {
    const tx = await conn.client.createPrepaidTransaction({
      buyerSkuCode: job.buyer_sku_code,
      customerNo: job.customer_no,
      refId: job.ref_id,
      maxPrice: Number(job.max_cost_idr) || undefined,
      cbUrl,
    });

    const outcome = classifyDigiflazzRc(tx.rc, tx.status);
    const { data: applied, error: applyErr } = await adminDb().rpc(
      "digiflazz_apply_provider_update",
      {
        _ref_id: job.ref_id,
        _outcome: outcome,
        _provider_status: tx.status || null,
        _provider_rc: tx.rc || null,
        _provider_message: tx.message || null,
        _provider_sn: tx.sn || null,
        _actual_cost_idr: typeof tx.price === "number" ? Math.round(tx.price) : null,
        _buyer_last_saldo:
          typeof tx.buyer_last_saldo === "number" ? Math.round(tx.buyer_last_saldo) : null,
        _source: "dispatch",
      },
    );
    if (applyErr) {
      console.error("[digiflazz-dispatch] apply_provider_update failed:", {
        refId: job.ref_id,
        outcome,
        code: applyErr.code,
        message: applyErr.message,
      });
    }

    if (typeof tx.buyer_last_saldo === "number" && !process.env.VITEST) {
      void maybeNotifyDigiflazzLowDeposit();
    }

    return {
      status: "dispatched" as const,
      outcome,
      state: (applied as { state?: string } | null)?.state ?? outcome,
      dbError: Boolean(applyErr),
    };
  } catch (err) {
    // Error jaringan / timeout saat dispatch: JANGAN auto-refund!
    // Pindahkan ke `pending` agar cron rekonsiliasi mengecek ulang `ref_id` sama setelah >= 65 detik.
    const isApiErr = err instanceof DigiflazzApiError;
    const isAmbiguousTransport = !isApiErr || err.code === "transport" || err.rc === "01";
    await adminDb().rpc("digiflazz_apply_provider_update", {
      _ref_id: job.ref_id,
      _outcome: isAmbiguousTransport ? "pending" : "ambiguous_review",
      _provider_status: "Pending",
      _provider_rc: isApiErr ? (err.rc ?? "01") : "01",
      _provider_message: isAmbiguousTransport
        ? "Menunggu rekonsiliasi status provider setelah gangguan sambungan."
        : "Respons provider memerlukan verifikasi admin.",
      _provider_sn: null,
      _actual_cost_idr: null,
      _buyer_last_saldo: null,
      _source: "dispatch",
    });
    return { status: "deferred" as const };
  }
}

/** Cron worker rekonsiliasi fallback untuk job `pending` yang belum menerima webhook. */
export async function runDigiflazzReconcileTick(limit = 10) {
  const conn = await configuredDigiflazzClient();
  if (!conn) return { status: "disabled" as const, checked: 0, escalatedOverdue: 0 };
  if (conn.creds.paused) return { status: "paused" as const, checked: 0, escalatedOverdue: 0 };

  const { data, error } = await adminDb().rpc("digiflazz_list_pending_for_reconcile", {
    _limit: limit,
  });
  if (error || !data) {
    return { status: "db_error" as const, checked: 0, escalatedOverdue: 0 };
  }
  const parsed = pendingReconcileSchema.safeParse(data);
  if (!parsed.success) {
    return { status: "invalid_data" as const, checked: 0, escalatedOverdue: 0 };
  }

  let checked = 0;
  let succeeded = 0;
  let refunded = 0;
  let review = 0;
  let dbErrors = 0;

  for (const job of parsed.data.items) {
    // Double-check hard-guard 85 hari di sisi Node (defense-in-depth bersama SQL)
    const windowCheck = isWithinDigiflazzStatusWindow(job.dispatched_at);
    if (!windowCheck.safe) {
      review += 1;
      continue;
    }

    try {
      const tx = await conn.client.checkPrepaidStatus({
        buyerSkuCode: job.buyer_sku_code,
        customerNo: job.customer_no,
        refId: job.ref_id,
        dispatchedAt: job.dispatched_at,
        maxPrice: Number(job.max_cost_idr) || undefined,
      });
      checked += 1;
      const outcome = classifyDigiflazzRc(tx.rc, tx.status);
      const { data: applied, error: applyErr } = await adminDb().rpc(
        "digiflazz_apply_provider_update",
        {
          _ref_id: job.ref_id,
          _outcome: outcome,
          _provider_status: tx.status || null,
          _provider_rc: tx.rc || null,
          _provider_message: tx.message || null,
          _provider_sn: tx.sn || null,
          _actual_cost_idr: typeof tx.price === "number" ? Math.round(tx.price) : null,
          _buyer_last_saldo:
            typeof tx.buyer_last_saldo === "number" ? Math.round(tx.buyer_last_saldo) : null,
          _source: "poll",
        },
      );
      if (applyErr) {
        dbErrors += 1;
        console.error("[digiflazz-reconcile] apply_provider_update failed:", {
          refId: job.ref_id,
          outcome,
          code: applyErr.code,
          message: applyErr.message,
        });
        continue;
      }
      const finalState = (applied as { state?: string; transitioned_to_succeeded?: boolean } | null)?.state;
      if (finalState === "succeeded") {
        succeeded += 1;
        if (
          (applied as { transitioned_to_succeeded?: boolean } | null)?.transitioned_to_succeeded &&
          !process.env.VITEST
        ) {
          void import("./wa-dispatch.server")
            .then(({ dispatchWhatsAppOrders }) => dispatchWhatsAppOrders(5))
            .catch(() => {});
        }
      } else if (finalState === "failed_refunded") refunded += 1;
      else if (finalState === "review") review += 1;
    } catch {
      // Gangguan jaringan sementara tidak memicu refund; cron akan mencoba ulang sesuai backoff.
      checked += 1;
    }
  }

  return {
    status: "ok" as const,
    checked,
    succeeded,
    refunded,
    review,
    dbErrors,
    escalatedOverdue: parsed.data.escalated_overdue,
  };
}
