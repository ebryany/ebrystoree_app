import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { statusTone } from "@/components/ebry/status";
import {
  BUYER_ORDER_FILTER_STATUSES,
  ORDER_STATUS_LABEL,
  customerAction,
  isBuyerActionRequired,
} from "@/lib/transaction-labels";

const PAGE_FILE = "src/routes/_authenticated/dashboard.pesanan.index.tsx";
const ORDERS_FN_FILE = "src/lib/orders.functions.ts";
const LABELS_FILE = "src/lib/transaction-labels.ts";

describe("Buyer Orders Redesign (/dashboard/pesanan)", () => {
  it("partitions every operational order status cleanly across filter tabs without drops or overlap", () => {
    const groups = Object.values(BUYER_ORDER_FILTER_STATUSES);
    const allGrouped = groups.flat();
    expect(new Set(allGrouped).size).toBe(allGrouped.length);

    const expectedOperational = Object.keys(ORDER_STATUS_LABEL).filter((s) => s !== "draft");
    for (const status of expectedOperational) {
      expect(allGrouped, `status "${status}" must belong to a filter tab`).toContain(status);
    }

    expect(BUYER_ORDER_FILTER_STATUSES.active).toContain("waiting_customer_data");
    expect(BUYER_ORDER_FILTER_STATUSES.active).toContain("waiting_customer_review");
    expect(BUYER_ORDER_FILTER_STATUSES.cancelled).toContain("refund_requested");
    expect(BUYER_ORDER_FILTER_STATUSES.cancelled).toContain("refund_processing");
    expect(BUYER_ORDER_FILTER_STATUSES.cancelled).toContain("disputed");
  });

  it("returns accurate, order-type-aware buyer actions and urgency classification", () => {
    expect(customerAction("awaiting_payment", null)).toBe("Selesaikan pembayaran");
    expect(customerAction("awaiting_payment", "rejected")).toBe("Unggah ulang bukti bayar");
    expect(customerAction("waiting_customer_data", "paid")).toBe("Lengkapi data pesanan");
    expect(customerAction("waiting_customer_review", "paid")).toBe("Tinjau & konfirmasi hasil");
    expect(customerAction("completed", "paid", "digital_product")).toBe("Buka akses produk");
    expect(customerAction("completed", "paid", "marketplace_service")).toBe(
      "Lihat hasil & invoice",
    );
    expect(customerAction("completed", "paid", "service")).toBe("Lihat hasil & invoice");
    expect(customerAction("refund_requested", "paid")).toBe("Pantau status refund");
    expect(customerAction("disputed", "paid")).toBe("Lihat detail sengketa");

    expect(isBuyerActionRequired("awaiting_payment")).toBe(true);
    expect(isBuyerActionRequired("waiting_customer_data")).toBe(true);
    expect(isBuyerActionRequired("waiting_customer_review")).toBe(true);
    expect(isBuyerActionRequired("in_progress")).toBe(false);
    expect(isBuyerActionRequired("completed")).toBe(false);
  });

  it("assigns accessible waiting tone to refund_requested with dark mode contrast support", () => {
    expect(statusTone("refund_requested")).toBe("waiting");
    const statusSrc = readFileSync("src/components/ebry/status.tsx", "utf8");
    expect(statusSrc).toContain("dark:text-warning");
  });

  it("meets anti-slop, mobile, accessibility, and modern-web-guidance invariants", () => {
    const page = readFileSync(PAGE_FILE, "utf8");
    const labels = readFileSync(LABELS_FILE, "utf8");

    expect(page).not.toContain("\u2014");
    expect(labels).not.toContain("\u2014");
    expect(page).not.toContain("Mantap!");
    expect(page).not.toContain("w-1 rounded-full bg-warning");
    expect(page).not.toContain("-mt-5");
    expect(page).not.toContain("aria-controls");

    expect(page).toContain('role="tablist"');
    expect(page).toContain('role="tab"');
    expect(page).toContain("aria-selected={selected}");
    expect(page).toContain("teras-tab-btn");
    expect(page).toContain('role="tabpanel"');
    expect(page).toContain("@container/order");
    expect(page).toContain('index >= 6 && "cv-row"');
    expect(page).toContain("text-base");
    expect(page).toContain("Coba lagi");
    expect(page).toContain("motion-reduce:animate-none");
    expect(page).toContain('tables: ["orders"]');
    expect(page).toContain("user_id=eq.${user.id}");
  });

  it("keeps listMyOrders strictly scoped to the authenticated user and sanitizes search input", () => {
    const ordersFn = readFileSync(ORDERS_FN_FILE, "utf8");
    expect(ordersFn).toContain("sanitizeSearchTerm");
    expect(ordersFn).toContain("BUYER_ORDER_FILTER_STATUSES");
    expect(ordersFn).toContain('.eq("user_id", uid)');
    expect(ordersFn).toContain("store_name_snapshot");
    expect(ordersFn).toContain("preview_image");
  });
});
