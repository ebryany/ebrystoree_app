import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readCurrentNataMember } from "./member.server";
import { requireNataPermission } from "./auth.server";
import { getNataGuestInvoice } from "./storefront.functions";
import { z } from "zod";

const scope = z.discriminatedUnion("type", [
  z.object({ type: z.literal("member") }).strict(),
  z.object({ type: z.literal("admin") }).strict(),
  z
    .object({
      type: z.literal("invoice"),
      invoiceNumber: z.string().regex(/^NATA-[A-Z0-9-]{1,35}$/),
      guestToken: z.string().max(128).optional(),
      whatsappLast4: z
        .string()
        .regex(/^\d{4}$/)
        .optional(),
    })
    .strict(),
]);

const clients = new Map<string, Set<(signal: string) => void>>();
let connected = false;
let channel: ReturnType<typeof supabaseAdmin.channel> | undefined;
function subscribe() {
  if (channel) return;
  channel = supabaseAdmin.channel("nata:internal:v1", { config: { private: true } });
  channel
    .on("broadcast", { event: "refresh" }, ({ payload }) => {
      const send = (key: string) => clients.get(key)?.forEach((fn) => fn("refresh"));
      if (payload?.invoice) {
        send("admin");
        send("invoice:" + payload.invoice);
      }
      if (payload?.member) send("member:" + payload.member);
    })
    .subscribe((status) => {
      connected = status === "SUBSCRIBED";
      for (const group of clients.values())
        group.forEach((fn) => fn(connected ? "ready" : "offline"));
    });
}

export async function liveStream(request: Request) {
  const origin = request.headers.get("origin");
  if (
    !origin ||
    origin !== `https://${request.headers.get("host")}` ||
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length") ?? Infinity) > 1024
  )
    return new Response(null, { status: 403 });
  const input = scope.safeParse(await request.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const data = input.data;
  let key: string;
  const denied = () => new Response(null, { status: 401 });
  if (data.type === "member") {
    const member = await readCurrentNataMember();
    if (!member) return denied();
    key = "member:" + member.id;
  } else if (data.type === "admin") {
    if (!(await requireNataPermission("orders").catch(() => null))) return denied();
    key = "admin";
  } else {
    const { invoiceNumber, guestToken, whatsappLast4 } = data;
    const result = await getNataGuestInvoice({
      data: { invoiceNumber, guestToken, whatsappLast4, triggerCheck: false },
    });
    if (!result.ok) return denied();
    key = "invoice:" + result.order.invoice_number;
  }
  const group = clients.get(key) ?? new Set<(signal: string) => void>();
  if (group.size >= 32 || clients.size >= 2000) return new Response(null, { status: 429 });
  subscribe();
  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (signal: string) => {
        if (closed) return;
        if ((controller.desiredSize ?? 0) <= 0) return stop();
        controller.enqueue(encoder.encode(`data: ${signal}\n\n`));
      };
      const heartbeat = setInterval(() => send("ping"), 15000);
      const expiry = setTimeout(() => stop(), 120000);
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(expiry);
        group.delete(send);
        if (!group.size) clients.delete(key);
        request.signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {
          /* Client disconnected. */
        }
      };
      clients.set(key, group);
      group.add(send);
      request.signal.addEventListener("abort", stop, { once: true });
      if (request.signal.aborted) return stop();
      send(connected ? "ready" : "connecting");
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
