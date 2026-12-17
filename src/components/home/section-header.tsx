import type { ReactNode } from "react";

/** Judul section beranda: tipografi tegas dan rapat, deskripsi singkat, aksi di kanan. */
export function SectionHeader({
  id,
  title,
  desc,
  action,
}: {
  id: string;
  title: ReactNode;
  desc?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-2xl">
        <h2 id={id} className="hp-heading text-[clamp(1.6rem,1.2rem+1.4vw,2.25rem)]">
          {title}
        </h2>
        {desc ? (
          <p className="mt-2 text-[15px] leading-relaxed text-[var(--home-ink-muted)]">{desc}</p>
        ) : null}
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  );
}
