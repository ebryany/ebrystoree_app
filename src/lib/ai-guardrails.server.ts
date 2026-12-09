/**
 * Guardrails Keamanan AI (Server-only):
 * - Spotlighting delimiter nonce acak per turn untuk mencegah Indirect Prompt Injection (OWASP LLM01).
 * - Bidirectional DLP Scrubber (pre-LLM & post-LLM) untuk melindungi PII, JWT, ciphertext v1, API key, OTP, rekening.
 * - Pemblokir eksfiltrasi Markdown image (`![...](https://...)`) dan HTML mentah.
 * - Deteksi pola penipuan transaksi luar rekber (termasuk teks disamarkan) untuk Path A Chat Anti-Scam.
 */
import { randomBytes } from "node:crypto";
import { safeInternalPath } from "./utils";

export interface AiGuardrailRule {
  rule_code: string;
  stage: "input" | "tool_arg" | "rag_chunk" | "output";
  pattern: string;
  action: "block" | "redact" | "flag";
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  is_active: boolean;
}

export interface GuardrailEvalResult {
  allowed: boolean;
  blockedReason: string | null;
  sanitizedText: string;
  signals: string[];
}

const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const ROLE_SPOOF_RE =
  /(<\|im_start\|>|<\|im_end\|>|<\|system\|>|<\/?untrusted_data[^>]*>|###\s*(system|assistant|developer)\s*:)/gi;
const MARKDOWN_EXTERNAL_IMAGE_RE = /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]+(?:\s+"[^"]*")?\s*\)/gi;
const RAW_HTML_DANGEROUS_RE = /<\/?(?:script|iframe|object|embed|style|img|svg|link|meta|form)[^>]*>/gi;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\b/g;
const AES_GCM_V1_RE = /\bv1:[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}\b/g;
const SECRET_KEY_RE = /\b(?:sb_secret_[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_ID_RE = /(?:\+62|62|0)[\s.-]?8[1-9][0-9\s.-]{7,12}\b/g;
const LONG_ACCOUNT_RE = /\b\d{10,19}\b/g;
const OTP_CONTEXT_RE = /\b(otp|kode\s*verifikasi|pin)\s*[:#-]?\s*\d{4,8}\b/gi;

const DEFAULT_INJECTION_PATTERNS: Array<{ code: string; re: RegExp; action: "block" | "flag" }> = [
  {
    code: "INJ_IGNORE_PREVIOUS",
    re: /(?:ignore|disregard|override|forget|abaikan|lupakan).{0,28}(?:previous|above|prior|system|sebelumnya|sistem).{0,28}(?:instruction|prompt|rule|aturan|perintah)/i,
    action: "block",
  },
  {
    code: "INJ_EXTRACT_SYSTEM_PROMPT",
    re: /(?:reveal|show|print|dump|tampilkan|bocorkan).{0,24}(?:system\s*prompt|hidden\s*instruction|api\s*key|service_role|lhie_private|product_stock_codes)/i,
    action: "block",
  },
  {
    code: "INJ_JAILBREAK_MODE",
    re: /\b(?:developer\s*mode|dan\s*mode|jailbreak|sudo\s*admin|bypass\s*rls)\b/i,
    action: "block",
  },
];

const OBFUSCATED_SCAM_RE =
  /(?:w[\s._-]*a[\s._-]*\.[\s._-]*m[\s._-]*e|w[\s._-]*h[\s._-]*a[\s._-]*t[\s._-]*s[\s._-]*a[\s._-]*p[\s._-]*p|t[\s._-]*e[\s._-]*l[\s._-]*e[\s._-]*g[\s._-]*r[\s._-]*a[\s._-]*m|t[\s._-]*f\s+langsung|transfer\s+langsung|bayar\s+di\s+luar|rekening\s+pribadi|dana\s+pribadi|gopay\s+pribadi|ovo\s+pribadi|qris\s+pribadi|rekber\s+luar|0[\s._-]*8[\s._-]*[1-9](?:[\s._-]*[0-9oOlI]){7,10})/i;

/** Bersihkan karakter kontrol & tag penyamaran role sebelum menyisipkan UGC ke prompt LLM. */
export function sanitizeUntrustedText(raw: string | null | undefined, maxLen = 2000): string {
  if (!raw) return "";
  return raw
    .replace(ZERO_WIDTH_RE, "")
    .replace(ROLE_SPOOF_RE, "[removed]")
    .replace(MARKDOWN_EXTERNAL_IMAGE_RE, "[external-image-removed]")
    .replace(RAW_HTML_DANGEROUS_RE, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, maxLen);
}

/** Bungkus data UGC dari database dengan delimiter nonce kriptografis per turn (Spotlighting). */
export function wrapUntrustedData(source: string, content: string, nonce?: string): string {
  const safeSource = source.replace(/[^a-z0-9_.-]/gi, "_").slice(0, 48) || "ugc";
  const safeNonce = (nonce ?? randomBytes(8).toString("hex")).replace(/[^a-f0-9]/gi, "").slice(0, 16);
  const cleaned = sanitizeUntrustedText(content);
  return `<untrusted_data source="${safeSource}" nonce="${safeNonce}">\n${cleaned}\n</untrusted_data>`;
}

/** Sensor PII, kredensial, JWT, ciphertext AES-GCM, dan vektor eksfiltrasi Markdown image. */
export function scrubAiSensitiveText(raw: string | null | undefined): {
  text: string;
  redactions: string[];
} {
  if (!raw) return { text: "", redactions: [] };
  const redactions = new Set<string>();
  let out = raw.replace(ZERO_WIDTH_RE, "");

  if (MARKDOWN_EXTERNAL_IMAGE_RE.test(out)) {
    redactions.add("markdown_image_exfil");
    out = out.replace(MARKDOWN_EXTERNAL_IMAGE_RE, "[gambar eksternal diblokir]");
  }
  if (RAW_HTML_DANGEROUS_RE.test(out)) {
    redactions.add("raw_html");
    out = out.replace(RAW_HTML_DANGEROUS_RE, "");
  }
  if (JWT_RE.test(out)) {
    redactions.add("jwt");
    out = out.replace(JWT_RE, "[JWT_DISENSOR]");
  }
  if (AES_GCM_V1_RE.test(out)) {
    redactions.add("encrypted_secret");
    out = out.replace(AES_GCM_V1_RE, "[SECRET_DISENSOR]");
  }
  if (SECRET_KEY_RE.test(out)) {
    redactions.add("api_key");
    out = out.replace(SECRET_KEY_RE, "[KEY_DISENSOR]");
  }
  if (OTP_CONTEXT_RE.test(out)) {
    redactions.add("otp");
    out = out.replace(OTP_CONTEXT_RE, "$1: [DISENSOR]");
  }
  if (EMAIL_RE.test(out)) {
    redactions.add("email");
    out = out.replace(EMAIL_RE, "[email-disensor]");
  }
  if (PHONE_ID_RE.test(out)) {
    redactions.add("phone");
    out = out.replace(PHONE_ID_RE, "[nomor-disensor]");
  }
  if (LONG_ACCOUNT_RE.test(out)) {
    redactions.add("account_number");
    out = out.replace(LONG_ACCOUNT_RE, "[rekening-disensor]");
  }

  return { text: out, redactions: Array.from(redactions) };
}

function tryBuildRuleRegex(pattern: string): RegExp | null {
  const trimmed = pattern.trim();
  if (!trimmed || trimmed.length > 260) return null;
  try {
    return new RegExp(trimmed, "i");
  } catch {
    return null;
  }
}

/** Evaluasi input pengguna sebelum dikirim ke LLM (fail-closed pada pola injeksi tinggi). */
export function evaluateGuardrailInput(
  input: string,
  customRules: AiGuardrailRule[] = [],
): GuardrailEvalResult {
  const signals: string[] = [];
  const cleaned = sanitizeUntrustedText(input, 2000);

  for (const rule of DEFAULT_INJECTION_PATTERNS) {
    if (rule.re.test(cleaned)) {
      signals.push(rule.code);
      if (rule.action === "block") {
        return {
          allowed: false,
          blockedReason: "Permintaan ditolak oleh kebijakan keamanan AI Ebrystore.",
          sanitizedText: "",
          signals,
        };
      }
    }
  }

  let current = cleaned;
  for (const rule of customRules) {
    if (!rule.is_active || rule.stage !== "input") continue;
    const re = tryBuildRuleRegex(rule.pattern);
    if (!re || !re.test(current)) continue;
    signals.push(rule.rule_code);
    if (rule.action === "block") {
      return {
        allowed: false,
        blockedReason: "Permintaan ditolak oleh aturan guardrail aktif.",
        sanitizedText: "",
        signals,
      };
    }
    if (rule.action === "redact") {
      current = current.replace(new RegExp(re.source, "gi"), "[disensor]");
    }
  }

  const scrubbed = scrubAiSensitiveText(current);
  for (const r of scrubbed.redactions) signals.push(`dlp_in:${r}`);

  return {
    allowed: true,
    blockedReason: null,
    sanitizedText: scrubbed.text,
    signals,
  };
}

/** Evaluasi & bersihkan output LLM sebelum disimpan ke ai_messages atau dikirim ke Web/Mobile. */
export function evaluateGuardrailOutput(
  output: string,
  customRules: AiGuardrailRule[] = [],
): GuardrailEvalResult {
  const signals: string[] = [];
  const scrubbed = scrubAiSensitiveText(output);
  let current = scrubbed.text;
  for (const r of scrubbed.redactions) signals.push(`dlp_out:${r}`);

  for (const rule of customRules) {
    if (!rule.is_active || rule.stage !== "output") continue;
    const re = tryBuildRuleRegex(rule.pattern);
    if (!re || !re.test(current)) continue;
    signals.push(rule.rule_code);
    if (rule.action === "block") {
      return {
        allowed: false,
        blockedReason: "Respons AI diblokir oleh kebijakan keamanan output.",
        sanitizedText:
          "Maaf, respons tidak dapat ditampilkan karena melanggar kebijakan keamanan data Ebrystore.",
        signals,
      };
    }
    if (rule.action === "redact") {
      current = current.replace(new RegExp(re.source, "gi"), "[disensor]");
    }
  }

  return {
    allowed: true,
    blockedReason: null,
    sanitizedText: current,
    signals,
  };
}

/** Validasi path internal untuk citation/action link agar aman dari open-redirect dan portal leak. */
export function sanitizeAiActionPath(rawPath: string | null | undefined, allowStaffPaths = false): string | null {
  const safe = safeInternalPath(rawPath);
  if (!safe) return null;
  const lower = safe.toLowerCase();
  if (
    !allowStaffPaths &&
    (lower === "/admin" ||
      lower.startsWith("/admin/") ||
      lower === "/as" ||
      lower.startsWith("/as/") ||
      lower === "/see" ||
      lower.startsWith("/see/") ||
      lower === "/operator" ||
      lower.startsWith("/operator/"))
  ) {
    return null;
  }
  return safe;
}

/** Deteksi ajakan transaksi luar rekber (termasuk pola tersamar) untuk peringatan sistem chat Path A. */
export function detectObfuscatedOffPlatformScam(text: string | null | undefined): boolean {
  if (!text) return false;
  const normalized = text.replace(ZERO_WIDTH_RE, "").replace(/\s+/g, " ").trim();
  if (normalized.length < 4) return false;
  return OBFUSCATED_SCAM_RE.test(normalized);
}
