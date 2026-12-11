/**
 * Klien SSE ringan untuk streaming jawaban AI token-per-token dari `/api/ai/stream`.
 * Mengirim Bearer token Supabase aktif + cookie same-origin (HMAC admin portal).
 */
import { supabase } from "@/integrations/supabase/client";

export interface StreamAiOptions<TDone> {
  payload: Record<string, unknown>;
  onMeta?: (meta: Record<string, unknown>) => void;
  onDelta: (chunk: string) => void;
  signal?: AbortSignal;
}

export async function consumeAiStream<TDone extends Record<string, unknown>>(
  opts: StreamAiOptions<TDone>,
): Promise<TDone> {
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) {
    throw new Error("Sesi login tidak ditemukan. Silakan masuk ulang.");
  }

  const res = await fetch("/api/ai/stream", {
    method: "POST",
    credentials: "same-origin",
    signal: opts.signal,
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(opts.payload),
  });

  if (!res.ok) {
    const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(errJson?.error || `Permintaan AI ditolak (HTTP ${res.status}).`);
  }

  const ct = (res.headers.get("content-type") ?? "").toLowerCase();
  if (!ct.includes("text/event-stream") || !res.body) {
    const json = (await res.json().catch(() => null)) as TDone | null;
    if (!json) throw new Error("Respons AI tidak valid.");
    return json;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let currentEvent = "message";
  let donePayload: TDone | null = null;
  let streamError: string | null = null;

  const flushBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    currentEvent = eventName;
    const raw = dataLines.join("\n");
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (currentEvent === "meta") {
        opts.onMeta?.(parsed);
      } else if (currentEvent === "delta") {
        const text = typeof parsed.text === "string" ? parsed.text : "";
        if (text) opts.onDelta(text);
      } else if (currentEvent === "done") {
        donePayload = parsed as TDone;
      } else if (currentEvent === "error") {
        streamError = typeof parsed.error === "string" ? parsed.error : "Gagal memproses respons AI.";
      }
    } catch {
      /* abaikan frame rusak */
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      if (part.trim()) flushBlock(part);
    }
  }
  const trailing = buffer + decoder.decode();
  if (trailing.trim()) flushBlock(trailing);

  if (streamError) {
    throw new Error(streamError);
  }
  if (!donePayload) {
    throw new Error("Koneksi streaming AI terhenti sebelum selesai.");
  }
  return donePayload;
}
