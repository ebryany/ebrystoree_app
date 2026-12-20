/**
 * Dispatcher Notifikasi Telegram untuk insiden keamanan Ebrystore SOC.
 *
 * Keamanan:
 * - Bot token WAJIB berasal dari `process.env.SECURITY_TELEGRAM_BOT_TOKEN` (tidak pernah disimpan di DB/client).
 * - Cooldown bawaan mencegah banjir notifikasi saat terjadi DDoS.
 * - Selalu fail-safe: kegagalan kirim Telegram tidak pernah mengganggu request utama.
 */

export type TelegramAlertSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

const SEVERITY_RANK: Record<TelegramAlertSeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const COOLDOWN_MS = 30_000;
const lastSentMap = new Map<string, number>();

function pruneCooldownMap(now: number) {
  if (lastSentMap.size <= 300) return;
  for (const [k, ts] of lastSentMap) {
    if (now - ts > COOLDOWN_MS * 4) lastSentMap.delete(k);
  }
}

export function isTelegramBotTokenConfigured(): boolean {
  return Boolean(process.env.SECURITY_TELEGRAM_BOT_TOKEN?.trim());
}

export function resolveTelegramChatId(dbChatId?: string | null): string | null {
  const fromDb = dbChatId?.trim();
  if (fromDb && /^-?[0-9]{4,32}$/.test(fromDb)) return fromDb;
  const fromEnv = process.env.SECURITY_TELEGRAM_CHAT_ID?.trim();
  if (fromEnv && /^-?[0-9]{4,32}$/.test(fromEnv)) return fromEnv;
  return null;
}

export function shouldDispatchBySeverity(
  severity: TelegramAlertSeverity,
  minSeverity: string | null | undefined,
): boolean {
  const threshold =
    minSeverity === "MEDIUM" || minSeverity === "HIGH" || minSeverity === "CRITICAL"
      ? minSeverity
      : "HIGH";
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[threshold];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function sendTelegramSecurityAlert(params: {
  severity: TelegramAlertSeverity;
  title: string;
  details: string;
  ip?: string | null;
  endpoint?: string | null;
  dedupKey?: string;
  chatIdOverride?: string | null;
  minSeverity?: string | null;
  enabled?: boolean;
  bypassCooldown?: boolean;
}): Promise<{ ok: boolean; skipped?: string; error?: string }> {
  if (params.enabled === false) return { ok: false, skipped: "disabled" };
  if (!params.bypassCooldown && !shouldDispatchBySeverity(params.severity, params.minSeverity)) {
    return { ok: false, skipped: "below_threshold" };
  }

  const token = process.env.SECURITY_TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return { ok: false, skipped: "missing_token" };

  const chatId = resolveTelegramChatId(params.chatIdOverride);
  if (!chatId) return { ok: false, skipped: "missing_chat_id" };

  const now = Date.now();
  const dedupKey = params.dedupKey || `${params.severity}:${params.title}:${params.ip ?? "-"}`;
  if (!params.bypassCooldown) {
    const prev = lastSentMap.get(dedupKey);
    if (prev && now - prev < COOLDOWN_MS) {
      return { ok: false, skipped: "cooldown" };
    }
    lastSentMap.set(dedupKey, now);
    pruneCooldownMap(now);
  }

  const wibTime = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(now));

  const lines = [
    `<b>[EBRYSTORE SOC · ${escapeHtml(params.severity)}]</b>`,
    `<b>${escapeHtml(params.title.slice(0, 140))}</b>`,
    escapeHtml(params.details.slice(0, 500)),
    params.ip ? `IP: <code>${escapeHtml(params.ip)}</code>` : null,
    params.endpoint ? `Path: <code>${escapeHtml(params.endpoint.slice(0, 160))}</code>` : null,
    `Waktu: ${escapeHtml(wibTime)} WIB`,
    `SOC: https://syssecurity-system.ebrystore.com/as/see/securityserv`,
  ].filter(Boolean);

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(5_000),
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `Telegram HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}
