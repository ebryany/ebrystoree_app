import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

const LazyStaffFlowCanvas = lazy(() =>
  import("@/components/staff/staff-flow-canvas").then((m) => ({
    default: m.StaffFlowCanvasWorkspace,
  })),
);

export const Route = createFileRoute("/staff/flow")({
  component: StaffFlowPage,
});

function StaffFlowPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div className="staff-card grid h-[520px] place-items-center text-xs text-[var(--staff-ink-muted)]">
        Memuat kanvas interaktif EbryFlow Studio...
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="staff-card grid h-[520px] place-items-center text-xs text-[var(--staff-ink-muted)]">
          Menyiapkan node &amp; koneksi real-time EbryFlow...
        </div>
      }
    >
      <LazyStaffFlowCanvas />
    </Suspense>
  );
}
