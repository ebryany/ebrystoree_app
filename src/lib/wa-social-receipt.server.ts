/**
 * Server-only: Generator Kartu Struk Social Proof (Zero PII, sharp + SVG)
 * dan Publisher Instagram Story/Feed melalui Composio MCP.
 *
 * Prinsip Keamanan & Privasi:
 * 1. Tidak pernah memuat nama lengkap, nomor HP/WA, email, kode lisensi,
 *    ataupun detail pesanan akademik (dikecualikan secara default).
 * 2. Gambar dirender deterministik via `sharp` + SVG menjadi JPEG tajam
 *    (1080x1920 Story / 1080x1350 Feed) dan disimpan di `catalog-images`
 *    prefix `social/receipts/<uuid>.jpg` agar mendapat TTL cache singkat
 *    dan dapat diambil Instagram lewat URL HTTPS publik `/api/public/catalog-image/...`.
 * 3. Kredensial Composio dibaca ketat dari env server (`COMPOSIO_CONSUMER_API_KEY`
 *    atau `COMPOSIO_API_KEY`) dan tidak pernah dikirim ke browser/log.
 */
import { randomUUID } from "node:crypto";
import { SITE_ORIGIN } from "./seo-url";
import { safeExternalHref } from "./utils";
import { loadWaCommerceConfig } from "./wa-commerce-checkout.server";
import {
  formatWibShort,
  maskBuyerNameForSocial,
  maskOrderNumberForSocial,
  type WaSocialReceiptFormat,
} from "./wa-commerce-copy";

const COMPOSIO_MCP_URL = "https://connect.composio.dev/mcp";
const COMPOSIO_TIMEOUT_MS = 25_000;

function readComposioApiKey(): string | null {
  const key = (
    process.env.COMPOSIO_CONSUMER_API_KEY ||
    process.env.COMPOSIO_API_KEY ||
    ""
  ).trim();
  return key.length >= 8 ? key : null;
}

export function isComposioServerConfigured(): boolean {
  return readComposioApiKey() !== null;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

/**
 * Render kartu bukti transaksi sosial (Zero PII) deterministik memakai SVG + `sharp` -> JPEG.
 */
export async function renderSocialReceiptCardJpeg(input: {
  orderNumberMasked: string;
  buyerLabelMasked: string;
  productTitle: string;
  channelLabel: string;
  paidAtWib: string;
  format: WaSocialReceiptFormat;
}): Promise<Buffer> {
  const isStory = input.format === "story_9_16";
  const width = 1080;
  const height = isStory ? 1920 : 1350;
  const cardTop = isStory ? 340 : 140;
  const cardHeight = isStory ? 1180 : 1040;

  const titleLines = wrapLines(input.productTitle || "Produk Digital Ebrystore", 26, 3);
  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="130" y="${cardTop + 375 + idx * 58}" font-family="DejaVu Sans, Arial, sans-serif" font-size="44" font-weight="700" fill="#0F172A">${escapeXml(line)}</text>`,
    )
    .join("\n");

  const metaTop = cardTop + 580;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#052E2B" />
  <rect x="64" y="${cardTop}" width="952" height="${cardHeight}" rx="40" fill="#FFFFFF" />
  <rect x="64" y="${cardTop}" width="952" height="148" rx="40" fill="#0F3D39" />
  <rect x="64" y="${cardTop + 100}" width="952" height="48" fill="#0F3D39" />

  <text x="130" y="${cardTop + 82}" font-family="DejaVu Sans, Arial, sans-serif" font-size="38" font-weight="700" fill="#FFFFFF">EBRYSTORE</text>
  <text x="130" y="${cardTop + 122}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#99F6E4">Rekber Otomatis &amp; Produk Digital Terverifikasi</text>

  <rect x="130" y="${cardTop + 210}" width="320" height="54" rx="27" fill="#DCFCE7" />
  <text x="162" y="${cardTop + 246}" font-family="DejaVu Sans, Arial, sans-serif" font-size="25" font-weight="700" fill="#166534">TRANSAKSI LUNAS</text>

  <text x="130" y="${cardTop + 312}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#64748B">ITEM TRANSAKSI</text>
  ${titleSvg}

  <line x1="130" y1="${metaTop}" x2="950" y2="${metaTop}" stroke="#E2E8F0" stroke-width="2" />

  <text x="130" y="${metaTop + 66}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#64748B">Nomor Pesanan</text>
  <text x="950" y="${metaTop + 66}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="700" fill="#0F172A">${escapeXml(input.orderNumberMasked)}</text>

  <text x="130" y="${metaTop + 136}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#64748B">Pembeli</text>
  <text x="950" y="${metaTop + 136}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="600" fill="#0F172A">${escapeXml(input.buyerLabelMasked)}</text>

  <text x="130" y="${metaTop + 206}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#64748B">Kanal</text>
  <text x="950" y="${metaTop + 206}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="600" fill="#0F172A">${escapeXml(input.channelLabel)}</text>

  <text x="130" y="${metaTop + 276}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#64748B">Waktu Lunas</text>
  <text x="950" y="${metaTop + 276}" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" font-weight="600" fill="#0F172A">${escapeXml(input.paidAtWib)}</text>

  <rect x="130" y="${metaTop + 340}" width="820" height="120" rx="22" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="2" />
  <text x="164" y="${metaTop + 392}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="700" fill="#0F3D39">Belanja produk digital &amp; jasa aman pakai rekber</text>
  <text x="164" y="${metaTop + 432}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" fill="#475569">app.ebrystore.my.id  |  Order cepat via WhatsApp</text>
</svg>`;

  const sharpMod = await import("sharp");
  const sharp = sharpMod.default;
  return sharp(Buffer.from(svg, "utf8"))
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
}

/** Panggil JSON-RPC Streamable HTTP ke Composio MCP secara aman (server-only). */
async function callComposioMcpRpc(
  apiKey: string,
  method: string,
  params: Record<string, unknown>,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMPOSIO_TIMEOUT_MS);
  try {
    const res = await fetch(COMPOSIO_MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "x-consumer-api-key": apiKey,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: randomUUID(),
        method,
        params,
      }),
      redirect: "error",
      signal: controller.signal,
    });

    const rawText = await res.text();
    if (!res.ok) {
      return { ok: false, error: `Composio MCP HTTP ${res.status}` };
    }

    // Streamable HTTP bisa mengembalikan JSON langsung atau frame SSE `data: {...}`
    let parsed: Record<string, unknown> | null = null;
    if (rawText.trim().startsWith("{")) {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } else {
      const dataLines = rawText
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .filter((l) => l && l !== "[DONE]");
      for (let i = dataLines.length - 1; i >= 0; i -= 1) {
        try {
          parsed = JSON.parse(dataLines[i]!) as Record<string, unknown>;
          break;
        } catch {
          // continue
        }
      }
    }

    if (!parsed) return { ok: false, error: "Respons Composio MCP tidak dapat dibaca." };
    if (parsed.error && typeof parsed.error === "object") {
      const msg = (parsed.error as { message?: string }).message ?? "Composio MCP error";
      return { ok: false, error: msg.slice(0, 180) };
    }
    return { ok: true, result: parsed.result };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error)?.name === "AbortError" ? "Koneksi Composio MCP timeout." : "Composio MCP tidak terjangkau.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Terbitkan kartu struk sosial yang sudah dirender ke Instagram (Story atau Feed) via Composio MCP.
 * Fail-closed bila `COMPOSIO_CONSUMER_API_KEY` belum disetel di env VPS.
 */
export async function publishSocialReceiptToInstagram(receiptId: string): Promise<{
  ok: boolean;
  error?: string;
  igMediaId?: string | null;
}> {
  const apiKey = readComposioApiKey();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  const { data: receipt } = await sb
    .from("wa_social_receipts")
    .select("*")
    .eq("id", receiptId)
    .maybeSingle();

  if (!receipt) return { ok: false, error: "Kartu struk tidak ditemukan." };
  if (receipt.status === "published") {
    return { ok: true, igMediaId: receipt.ig_media_id ?? null };
  }

  if (!apiKey) {
    await sb
      .from("wa_social_receipts")
      .update({
        status: "failed",
        error: "COMPOSIO_CONSUMER_API_KEY belum disetel di environment server VPS.",
      })
      .eq("id", receiptId);
    return { ok: false, error: "COMPOSIO_CONSUMER_API_KEY belum dikonfigurasi di server." };
  }

  const cfg = await loadWaCommerceConfig();
  const isStory = receipt.format === "story_9_16";

  // Cari daftar tool Instagram yang tersedia di Composio MCP saat ini
  const listRes = await callComposioMcpRpc(apiKey, "tools/list", {});
  if (!listRes.ok) {
    await sb
      .from("wa_social_receipts")
      .update({ status: "failed", error: listRes.error })
      .eq("id", receiptId);
    return { ok: false, error: listRes.error };
  }

  const toolsRaw = (listRes.result as { tools?: Array<{ name?: string }> } | null)?.tools ?? [];
  const toolNames = toolsRaw.map((t) => String(t.name ?? "")).filter(Boolean);

  // Dukungan Composio Tool Router (`COMPOSIO_MULTI_EXECUTE_TOOL` / direct `INSTAGRAM_CREATE_MEDIA_CONTAINER` + `INSTAGRAM_CREATE_POST`)
  const hasDirectCreate = toolNames.some((n) => /INSTAGRAM_CREATE_MEDIA_CONTAINER/i.test(n));
  const hasDirectPublish = toolNames.some((n) => /INSTAGRAM_CREATE_POST/i.test(n));
  const hasMultiExec = toolNames.find((n) => /COMPOSIO_MULTI_EXECUTE_TOOL/i.test(n));

  let igMediaId: string | null = null;
  let igPermalink: string | null = null;

  if (hasDirectCreate && hasDirectPublish) {
    const createTool = toolNames.find((n) => /INSTAGRAM_CREATE_MEDIA_CONTAINER/i.test(n))!;
    const publishTool = toolNames.find((n) => /INSTAGRAM_CREATE_POST/i.test(n))!;
    const createRes = await callComposioMcpRpc(apiKey, "tools/call", {
      name: createTool,
      arguments: {
        image_url: receipt.public_image_url,
        ...(isStory ? { media_type: "STORIES" } : { caption: receipt.caption }),
        ...(cfg.composio_instagram_account_id
          ? { ig_user_id: cfg.composio_instagram_account_id }
          : {}),
      },
    });
    if (!createRes.ok) {
      await sb.from("wa_social_receipts").update({ status: "failed", error: createRes.error }).eq("id", receiptId);
      return { ok: false, error: createRes.error };
    }
    const textBlob = JSON.stringify(createRes.result);
    const idMatch = textBlob.match(/"(?:id|creation_id)"\s*:\s*"([^"]+)"/);
    const creationId = idMatch?.[1] ?? null;
    if (!creationId) {
      const errMsg = "Instagram container belum mengembalikan creation_id. Pastikan akun IG Business terhubung di Composio.";
      await sb.from("wa_social_receipts").update({ status: "failed", error: errMsg }).eq("id", receiptId);
      return { ok: false, error: errMsg };
    }
    const pubRes = await callComposioMcpRpc(apiKey, "tools/call", {
      name: publishTool,
      arguments: {
        creation_id: creationId,
        ...(cfg.composio_instagram_account_id
          ? { ig_user_id: cfg.composio_instagram_account_id }
          : {}),
      },
    });
    if (!pubRes.ok) {
      await sb.from("wa_social_receipts").update({ status: "failed", error: pubRes.error }).eq("id", receiptId);
      return { ok: false, error: pubRes.error };
    }
    const pubBlob = JSON.stringify(pubRes.result);
    igMediaId = pubBlob.match(/"id"\s*:\s*"([^"]+)"/)?.[1] ?? creationId;
    igPermalink = safeExternalHref(pubBlob.match(/"permalink"\s*:\s*"(https:\/\/[^"]+)"/)?.[1] ?? null) ?? null;
  } else if (hasMultiExec) {
    const execRes = await callComposioMcpRpc(apiKey, "tools/call", {
      name: hasMultiExec,
      arguments: {
        tools: [
          {
            tool_slug: "INSTAGRAM_CREATE_MEDIA_CONTAINER",
            arguments: {
              image_url: receipt.public_image_url,
              ...(isStory ? { media_type: "STORIES" } : { caption: receipt.caption }),
              ...(cfg.composio_instagram_account_id
                ? { ig_user_id: cfg.composio_instagram_account_id }
                : {}),
            },
          },
        ],
      },
    });
    if (!execRes.ok) {
      await sb.from("wa_social_receipts").update({ status: "failed", error: execRes.error }).eq("id", receiptId);
      return { ok: false, error: execRes.error };
    }
    const blob = JSON.stringify(execRes.result);
    const creationId = blob.match(/"(?:id|creation_id)"\s*:\s*"([^"]+)"/)?.[1] ?? null;
    if (!creationId) {
      const errMsg = "Akun Instagram Business belum terhubung di Composio OAuth.";
      await sb.from("wa_social_receipts").update({ status: "failed", error: errMsg }).eq("id", receiptId);
      return { ok: false, error: errMsg };
    }
    const pubRes = await callComposioMcpRpc(apiKey, "tools/call", {
      name: hasMultiExec,
      arguments: {
        tools: [
          {
            tool_slug: "INSTAGRAM_CREATE_POST",
            arguments: {
              creation_id: creationId,
              ...(cfg.composio_instagram_account_id
                ? { ig_user_id: cfg.composio_instagram_account_id }
                : {}),
            },
          },
        ],
      },
    });
    if (!pubRes.ok) {
      await sb.from("wa_social_receipts").update({ status: "failed", error: pubRes.error }).eq("id", receiptId);
      return { ok: false, error: pubRes.error };
    }
    const pubBlob = JSON.stringify(pubRes.result);
    igMediaId = pubBlob.match(/"id"\s*:\s*"([^"]+)"/)?.[1] ?? creationId;
    igPermalink = safeExternalHref(pubBlob.match(/"permalink"\s*:\s*"(https:\/\/[^"]+)"/)?.[1] ?? null) ?? null;
  } else {
    const errMsg = "Toolkit Instagram belum aktif di akun Composio MCP.";
    await sb.from("wa_social_receipts").update({ status: "failed", error: errMsg }).eq("id", receiptId);
    return { ok: false, error: errMsg };
  }

  await sb
    .from("wa_social_receipts")
    .update({
      status: "published",
      ig_media_id: igMediaId,
      ig_permalink: igPermalink,
      error: null,
      published_at: new Date().toISOString(),
    })
    .eq("id", receiptId);

  return { ok: true, igMediaId };
}

/**
 * Dipanggil aman secara fail-safe pasca-pelunasan pesanan (`runPostOrderSettlementHooks`).
 * Merender kartu struk tersamarkan (Zero PII), mengunggah ke `catalog-images`,
 * lalu mempublikasikan ke Instagram Story (atau menahan di antrean persetujuan).
 */
export async function enqueueSocialReceiptForOrder(orderId: string): Promise<void> {
  const cfg = await loadWaCommerceConfig();
  if (!cfg.social_receipt_enabled) return;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabaseAdmin as any;

  // Idempotensi: cek apakah order sudah pernah dibuatkan kartu struk
  const { data: existing } = await sb
    .from("wa_social_receipts")
    .select("id")
    .eq("order_id", orderId)
    .maybeSingle();
  if (existing) return;

  const { data: order } = await sb
    .from("orders")
    .select("id, order_number, user_id, order_type, status, paid_at, order_items(name_snapshot)")
    .eq("id", orderId)
    .maybeSingle();

  if (!order || !["paid", "completed"].includes(String(order.status))) return;

  // Kecualikan pesanan layanan akademik demi privasi klien
  if (cfg.social_receipt_exclude_academic && order.order_type === "service") {
    return;
  }

  const [{ data: profile }, { data: waOrder }] = await Promise.all([
    sb.from("profiles").select("full_name").eq("id", order.user_id).maybeSingle(),
    sb.from("wa_cs_orders").select("guest_name, is_guest").eq("order_id", order.id).maybeSingle(),
  ]);

  const rawBuyerName = (waOrder?.guest_name as string | null) ?? (profile?.full_name as string | null);
  const buyerLabelMasked = maskBuyerNameForSocial(rawBuyerName);
  const orderNumberMasked = maskOrderNumberForSocial(String(order.order_number ?? ""));
  const items = Array.isArray(order.order_items) ? (order.order_items as Array<{ name_snapshot?: string }>) : [];
  const firstProduct = items[0]?.name_snapshot?.trim() || "Produk Digital Ebrystore";
  const productTitlePublic =
    items.length > 1 ? `${firstProduct} (+${items.length - 1} item)` : firstProduct;
  const channelLabel = waOrder ? "WhatsApp Commerce" : "Website Ebrystore";
  const paidAtWib = formatWibShort(order.paid_at ?? new Date().toISOString()) || "Baru saja";

  // Cek kuota harian & jeda minimal bila mode auto_story
  let quotaSkipped = false;
  if (cfg.social_receipt_mode === "auto_story") {
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const { data: recentPubs, count } = await sb
      .from("wa_social_receipts")
      .select("published_at", { count: "exact" })
      .eq("status", "published")
      .gte("published_at", startOfDay.toISOString())
      .order("published_at", { ascending: false })
      .limit(1);

    if ((count ?? 0) >= cfg.social_receipt_daily_limit) {
      quotaSkipped = true;
    } else if (recentPubs?.[0]?.published_at) {
      const diffMs = Date.now() - Date.parse(String(recentPubs[0].published_at));
      if (Number.isFinite(diffMs) && diffMs < cfg.social_receipt_min_interval_minutes * 60_000) {
        quotaSkipped = true;
      }
    }
  }

  const jpegBuf = await renderSocialReceiptCardJpeg({
    orderNumberMasked,
    buyerLabelMasked,
    productTitle: productTitlePublic,
    channelLabel,
    paidAtWib,
    format: cfg.social_receipt_format,
  });

  const fileId = randomUUID();
  const storagePath = `social/receipts/${fileId}.jpg`;
  const { error: uploadErr } = await supabaseAdmin.storage
    .from("catalog-images")
    .upload(storagePath, jpegBuf, { contentType: "image/jpeg", upsert: false });

  if (uploadErr) {
    console.error("[wa-social-receipt] gagal upload kartu struk:", uploadErr.message);
    return;
  }

  const publicImageUrl = `${SITE_ORIGIN}/api/public/catalog-image/${storagePath}`;
  const caption = `Transaksi lunas ${productTitlePublic} (${orderNumberMasked}) via ${channelLabel}. Order aman dengan rekber di app.ebrystore.my.id.`;

  const initialStatus = quotaSkipped
    ? "skipped_quota"
    : cfg.social_receipt_mode === "approval_queue"
      ? "pending_approval"
      : "queued";

  const { data: inserted, error: insErr } = await sb
    .from("wa_social_receipts")
    .insert({
      order_id: order.id,
      order_number_masked: orderNumberMasked,
      buyer_label_masked: buyerLabelMasked,
      product_title_public: productTitlePublic,
      channel_label: channelLabel,
      format: cfg.social_receipt_format,
      storage_path: storagePath,
      public_image_url: publicImageUrl,
      caption,
      status: initialStatus,
    })
    .select("id")
    .maybeSingle();

  if (insErr || !inserted?.id) {
    if (insErr?.code !== "23505") {
      console.error("[wa-social-receipt] gagal insert record:", insErr?.message);
    }
    return;
  }

  if (initialStatus === "queued") {
    await publishSocialReceiptToInstagram(String(inserted.id));
  }
}
