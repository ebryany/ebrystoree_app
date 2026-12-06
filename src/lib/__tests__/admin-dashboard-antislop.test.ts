import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const readSrc = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), "utf8");

describe("Admin Operational Dashboard Anti-Slop Contracts", () => {
  it("menghapus template slop, em-dash, sapaan generik, dan menjaga batas realtime aman", () => {
    const adminIndex = readSrc("src/routes/_authenticated/admin/index.tsx");
    const monitoring = readSrc("src/components/ebry/order-monitoring.tsx");

    expect(adminIndex).not.toContain("\u2014");
    expect(monitoring).not.toContain("\u2014");
    expect(adminIndex).not.toContain("Selamat pagi");
    expect(adminIndex).not.toContain("border-dashed");
    expect(adminIndex).not.toContain('"audit_logs"');
    expect(adminIndex).not.toContain("CheckCircle2");
  });

  it("menerapkan triase antrean berbasis prioritas, ledger keuangan asimetris, dan tabel aksesibel", () => {
    const adminIndex = readSrc("src/routes/_authenticated/admin/index.tsx");

    // Triase antrean aktif vs bersih (disclosure native tanpa 8 kartu 0 seragam)
    expect(adminIndex).toContain("hotQueues");
    expect(adminIndex).toContain("clearQueues");
    expect(adminIndex).toContain("<details");
    expect(adminIndex).toContain("<summary");

    // Hierarki ledger keuangan asimetris
    expect(adminIndex).toContain("Pendapatan bersih setelah refund");
    expect(adminIndex).toContain("Rata-rata per order");
    expect(adminIndex).toContain("tabular-nums");

    // Kontrak tabel responsif aksesibel (modern-web-guidance: responsive-table)
    expect(adminIndex).toContain('role="region"');
    expect(adminIndex).toContain("tabIndex={0}");
    expect(adminIndex).toContain("sticky top-0");

    // Label audit manusiawi tanpa kode mesin mentah sebagai judul utama
    expect(adminIndex).toContain("formatAuditAction");
  });
});
