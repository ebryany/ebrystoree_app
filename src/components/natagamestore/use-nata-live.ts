import { useEffect, useRef, useState } from "react";

type Scope =
  | { type: "admin" | "member" }
  | { type: "invoice"; invoiceNumber: string; guestToken?: string; whatsappLast4?: string };
export function useNataLive(scope: Scope | null, refresh: () => void, owner = "") {
  const [online, setOnline] = useState(false);
  const latest = useRef(refresh);
  latest.current = refresh;
  const body = scope ? JSON.stringify(scope) : null;
  useEffect(() => {
    setOnline(false);
    if (!body) return;
    const abort = new AbortController();
    let retry: number, update: number, watchdog: number;
    let queued = false;
    const connect = async () => {
      const link = new AbortController();
      const close = () => link.abort();
      abort.signal.addEventListener("abort", close);
      let delay = 10000;
      const reset = () => {
        clearTimeout(watchdog);
        watchdog = window.setTimeout(close, 35000);
      };
      try {
        reset();
        const res = await fetch("/api/public/nata-live", {
          method: "POST",
          body,
          headers: { "Content-Type": "application/json" },
          signal: link.signal,
        });
        if (!res.ok || !res.body) {
          delay = 30000;
          return;
        }
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        while (!link.signal.aborted) {
          const part = await reader.read();
          if (part.done) {
            delay = 1000;
            break;
          }
          reset();
          const lines = (buffer + part.value).split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (line === "data: offline") setOnline(false);
            if (line === "data: ready") setOnline(true);
            if ((line === "data: refresh" || line === "data: ready") && !queued) {
              queued = true;
              update = window.setTimeout(() => {
                queued = false;
                latest.current();
              }, 250);
            }
          }
        }
      } catch {
        /* Polling remains active during reconnects. */
      } finally {
        clearTimeout(watchdog);
        abort.signal.removeEventListener("abort", close);
        close();
        if (!abort.signal.aborted) {
          setOnline(false);
          retry = window.setTimeout(connect, delay);
        }
      }
    };
    void connect();
    return () => {
      abort.abort();
      clearTimeout(retry);
      clearTimeout(update);
      clearTimeout(watchdog);
    };
  }, [body, owner]);
  return online;
}
