import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isWithinDigiflazzStatusWindow } from "./digiflazz";

const DIGIFLAZZ_BASE_URL = "https://api.digiflazz.com/v1";

export class DigiflazzApiError extends Error {
  constructor(
    readonly code:
      | "invalid_config"
      | "transport"
      | "invalid_response"
      | "rate_limited"
      | "age_85d_guard"
      | "upstream_error",
    readonly rc?: string,
    readonly httpStatus?: number,
    readonly providerMessage?: string,
  ) {
    super(`Digiflazz: ${code}${rc ? ` (rc=${rc})` : ""}`);
  }
}

export function md5Hex(input: string): string {
  return createHash("md5").update(input, "utf8").digest("hex");
}

export function sha256Hex(raw: Buffer | string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/**
 * Verifikasi header `X-Hub-Signature: sha1=<HMAC_SHA1_HEX>` dari Digiflazz secara fail-closed
 * menggunakan `crypto.timingSafeEqual` atas raw body bytes.
 */
export function verifyDigiflazzWebhookSignature(params: {
  rawBody: Buffer;
  headerSignature: string | null | undefined;
  secret: string | null | undefined;
}): { ok: boolean; reason: "ok" | "missing_secret" | "missing_signature" | "invalid_format" | "mismatch" } {
  const secret = params.secret?.trim() ?? "";
  if (!secret) return { ok: false, reason: "missing_secret" };

  const header = params.headerSignature?.trim() ?? "";
  if (!header) return { ok: false, reason: "missing_signature" };

  const match = /^sha1=([a-fA-F0-9]{40})$/.exec(header);
  if (!match) return { ok: false, reason: "invalid_format" };

  const providedHex = match[1].toLowerCase();
  const expectedHex = createHmac("sha1", secret).update(params.rawBody).digest("hex").toLowerCase();

  const providedBuf = Buffer.from(providedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (providedBuf.length !== expectedBuf.length) {
    return { ok: false, reason: "mismatch" };
  }
  if (!timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, reason: "mismatch" };
  }
  return { ok: true, reason: "ok" };
}

const depositResponseSchema = z.object({
  data: z.object({
    deposit: z.coerce.number().nonnegative(),
  }),
});

const prepaidPriceItemSchema = z.object({
  product_name: z.string(),
  category: z.string(),
  brand: z.string(),
  type: z.string().optional().default("Umum"),
  seller_name: z.string().optional().nullable(),
  price: z.coerce.number().nonnegative(),
  buyer_sku_code: z.string().min(1),
  buyer_product_status: z.boolean().optional().default(false),
  seller_product_status: z.boolean().optional().default(false),
  unlimited_stock: z.boolean().optional().default(false),
  stock: z.coerce.number().int().nonnegative().optional().default(0),
  multi: z.boolean().optional().default(false),
  start_cut_off: z.string().optional().nullable().default(""),
  end_cut_off: z.string().optional().nullable().default(""),
  desc: z.string().optional().nullable().default(""),
});

const errorDataSchema = z.object({
  data: z.object({
    rc: z.string().optional(),
    message: z.string().optional(),
    status: z.string().optional(),
  }),
});

export const digiflazzTxDataSchema = z.object({
  ref_id: z.string().min(1),
  customer_no: z.string().optional().default(""),
  buyer_sku_code: z.string().optional().default(""),
  message: z.string().optional().default(""),
  status: z.string().optional().default(""),
  rc: z.string().optional().default(""),
  sn: z.string().optional().nullable().default(""),
  buyer_last_saldo: z.coerce.number().optional().nullable(),
  price: z.coerce.number().optional().nullable(),
  tele: z.string().optional().nullable(),
  wa: z.string().optional().nullable(),
  trx_id: z.string().optional().nullable(),
});

export const digiflazzWebhookPayloadSchema = z.object({
  data: digiflazzTxDataSchema,
});

const plnInquiryDataSchema = z.object({
  data: z.object({
    tr_id: z.string().optional().nullable(),
    rc: z.string().optional().default(""),
    message: z.string().optional().default(""),
    customer_no: z.string().optional().default(""),
    meter_no: z.string().optional().nullable(),
    subscriber_id: z.string().optional().nullable(),
    name: z.string().optional().nullable(),
    segment_power: z.string().optional().nullable(),
  }),
});

export type DigiflazzPrepaidPriceItem = z.infer<typeof prepaidPriceItemSchema>;
export type DigiflazzTxData = z.infer<typeof digiflazzTxDataSchema>;
export type DigiflazzPlnInquiry = z.infer<typeof plnInquiryDataSchema>["data"];

export interface DigiflazzClientConfig {
  username: string;
  apiKey: string;
  mode: "sandbox" | "production";
  fetcher?: typeof fetch;
}

export function createDigiflazzClient(config: DigiflazzClientConfig) {
  const username = config.username.trim();
  const apiKey = config.apiKey.trim();
  const fetcher = config.fetcher ?? fetch;
  if (!username || !apiKey || /\s/.test(username) || /\s/.test(apiKey)) {
    throw new DigiflazzApiError("invalid_config");
  }

  async function postJson(path: string, body: Record<string, unknown>): Promise<unknown> {
    let response: Response;
    try {
      response = await fetcher(`${DIGIFLAZZ_BASE_URL}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify(body),
      });
    } catch {
      throw new DigiflazzApiError("transport");
    }

    let rawText: string;
    try {
      rawText = await response.text();
    } catch {
      throw new DigiflazzApiError("transport", undefined, response.status);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new DigiflazzApiError("invalid_response", undefined, response.status);
    }

    if (response.status === 429) {
      const errObj = errorDataSchema.safeParse(parsed);
      throw new DigiflazzApiError(
        "rate_limited",
        errObj.data?.data.rc ?? "83",
        429,
        errObj.data?.data.message,
      );
    }

    if (response.status >= 500) {
      const errObj = errorDataSchema.safeParse(parsed);
      throw new DigiflazzApiError(
        "upstream_error",
        errObj.data?.data.rc ?? "99",
        response.status,
        errObj.data?.data.message,
      );
    }

    return parsed;
  }

  return {
    mode: config.mode,
    username,

    async checkBalance(): Promise<{ depositIdr: number }> {
      const sign = md5Hex(`${username}${apiKey}depo`);
      const payload = await postJson("/cek-saldo", {
        cmd: "deposit",
        username,
        sign,
      });
      const ok = depositResponseSchema.safeParse(payload);
      if (ok.success) {
        return { depositIdr: Math.round(ok.data.data.deposit) };
      }
      const err = errorDataSchema.safeParse(payload);
      throw new DigiflazzApiError(
        "upstream_error",
        err.data?.data.rc,
        undefined,
        err.data?.data.message,
      );
    },

    async fetchPrepaidPriceList(filters?: {
      code?: string;
      category?: string;
      brand?: string;
      type?: string;
    }): Promise<DigiflazzPrepaidPriceItem[]> {
      const sign = md5Hex(`${username}${apiKey}pricelist`);
      const body: Record<string, unknown> = {
        cmd: "prepaid",
        username,
        sign,
      };
      if (filters?.code) body.code = filters.code;
      if (filters?.category) body.category = filters.category;
      if (filters?.brand) body.brand = filters.brand;
      if (filters?.type) body.type = filters.type;

      const payload = await postJson("/price-list", body);
      const listRes = z.object({ data: z.array(prepaidPriceItemSchema) }).safeParse(payload);
      if (listRes.success) {
        return listRes.data.data;
      }
      const err = errorDataSchema.safeParse(payload);
      const rc = err.data?.data.rc;
      if (rc === "83") {
        throw new DigiflazzApiError("rate_limited", "83", 429, err.data?.data.message);
      }
      throw new DigiflazzApiError("upstream_error", rc, undefined, err.data?.data.message);
    },

    async createPrepaidTransaction(params: {
      buyerSkuCode: string;
      customerNo: string;
      refId: string;
      maxPrice?: number;
      cbUrl?: string;
      testing?: boolean;
    }): Promise<DigiflazzTxData> {
      const sign = md5Hex(`${username}${apiKey}${params.refId}`);
      const body: Record<string, unknown> = {
        username,
        buyer_sku_code: params.buyerSkuCode,
        customer_no: params.customerNo,
        ref_id: params.refId,
        sign,
      };
      if (typeof params.maxPrice === "number" && params.maxPrice > 0) {
        body.max_price = Math.round(params.maxPrice);
      }
      if (params.cbUrl && /^https:\/\//i.test(params.cbUrl.trim())) {
        body.cb_url = params.cbUrl.trim();
      }
      if (params.testing || config.mode === "sandbox") {
        body.testing = true;
      }

      const payload = await postJson("/transaction", body);
      const parsed = z.object({ data: digiflazzTxDataSchema }).safeParse(payload);
      if (!parsed.success) {
        const err = errorDataSchema.safeParse(payload);
        throw new DigiflazzApiError(
          "invalid_response",
          err.data?.data.rc,
          undefined,
          err.data?.data.message,
        );
      }
      return parsed.data.data;
    },

    /**
     * Cek status transaksi prabayar Digiflazz (mengirim ulang `/v1/transaction` dengan `ref_id` sama).
     * Wajib melewati hard-guard < 85 hari agar tidak pernah diproses sebagai transaksi baru!
     */
    async checkPrepaidStatus(params: {
      buyerSkuCode: string;
      customerNo: string;
      refId: string;
      dispatchedAt: string | Date;
      maxPrice?: number;
      testing?: boolean;
    }): Promise<DigiflazzTxData> {
      const guard = isWithinDigiflazzStatusWindow(params.dispatchedAt);
      if (!guard.safe) {
        throw new DigiflazzApiError(
          "age_85d_guard",
          undefined,
          undefined,
          "Cek status diblokir otomatis: transaksi mendekati atau melewati batas 85 hari Digiflazz.",
        );
      }
      return this.createPrepaidTransaction({
        buyerSkuCode: params.buyerSkuCode,
        customerNo: params.customerNo,
        refId: params.refId,
        maxPrice: params.maxPrice,
        testing: params.testing,
      });
    },

    async inquiryPln(customerNo: string): Promise<DigiflazzPlnInquiry> {
      const cleanNo = customerNo.trim();
      const sign = md5Hex(`${username}${apiKey}${cleanNo}`);
      const payload = await postJson("/inquiry-pln", {
        username,
        customer_no: cleanNo,
        sign,
      });
      const parsed = plnInquiryDataSchema.safeParse(payload);
      if (!parsed.success) {
        const err = errorDataSchema.safeParse(payload);
        if (err.data?.data.rc === "86") {
          throw new DigiflazzApiError("rate_limited", "86", 429, err.data?.data.message);
        }
        throw new DigiflazzApiError(
          "invalid_response",
          err.data?.data.rc,
          undefined,
          err.data?.data.message,
        );
      }
      if (parsed.data.data.rc === "86") {
        throw new DigiflazzApiError("rate_limited", "86", 429, parsed.data.data.message);
      }
      return parsed.data.data;
    },
  };
}
