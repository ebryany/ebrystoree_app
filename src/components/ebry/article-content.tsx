import { Fragment, type ReactNode } from "react";
import { isSafeUrl } from "@/lib/website-settings";

export type ArticleHeading = {
  id: string;
  text: string;
  level: 2 | 3;
};

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/(\*\*|__|\*|_|`)/g, "")
    .trim();
}

function slugifyHeading(text: string, fallbackIndex: number): string {
  const base = stripInlineMarkdown(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return base || `bagian-${fallbackIndex}`;
}

/** Ekstrak heading Markdown (# dan ##) secara deterministik untuk Daftar Isi scrollspy. */
export function extractArticleHeadings(content: string): ArticleHeading[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const seen = new Map<string, number>();
  const headings: ArticleHeading[] = [];

  for (const raw of lines) {
    const match = /^(#{1,2})\s+(.*)$/.exec(raw.trim());
    if (!match) continue;
    const rawLevel = match[1].length;
    const label = stripInlineMarkdown(match[2]);
    if (!label) continue;
    const base = slugifyHeading(label, headings.length + 1);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    const id = count === 1 ? base : `${base}-${count}`;
    headings.push({
      id,
      text: label,
      level: rawLevel === 1 ? 2 : 3,
    });
  }

  return headings;
}

/** Render subset Markdown (heading, list, kutipan, pemisah, tebal/miring/kode/tautan). */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${i++}`;
    if (token.startsWith("**"))
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      );
    else if (token.startsWith("`"))
      nodes.push(
        <code
          key={key}
          className="rounded-md border border-border/70 bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      );
    else if (token.startsWith("[")) {
      const label = token.slice(1, token.indexOf("]"));
      const rawHref = token.slice(token.indexOf("(") + 1, -1).trim();
      if (isSafeUrl(rawHref)) {
        const external = /^https?:/i.test(rawHref);
        nodes.push(
          <a
            key={key}
            href={rawHref}
            {...(external ? { rel: "noopener noreferrer nofollow", target: "_blank" } : {})}
            className="font-semibold text-[#3B6300] underline decoration-[#3B6300]/45 underline-offset-4 transition-colors hover:decoration-[#3B6300] dark:text-[#C6F432] dark:decoration-[#C6F432]/45 dark:hover:decoration-[#C6F432]"
          >
            {label}
          </a>,
        );
      } else {
        // Skema tautan tidak aman (javascript:, data:, vbscript:, file:): render sebagai teks biasa.
        nodes.push(<Fragment key={key}>{label}</Fragment>);
      }
    } else nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function ArticleContent({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let ordered = false;
  let paragraph: string[] = [];
  const seenHeadingIds = new Map<string, number>();
  let headingCounter = 0;

  const flushList = () => {
    if (!list.length) return;
    const items = list.map((item, i) => (
      <li key={i} className="pl-1 leading-8 marker:text-[#3B6300] dark:marker:text-[#C6F432]">
        {inline(item, `li-${blocks.length}-${i}`)}
      </li>
    ));
    blocks.push(
      ordered ? (
        <ol key={`b${blocks.length}`} className="ml-5 list-decimal space-y-2.5 text-foreground/85">
          {items}
        </ol>
      ) : (
        <ul key={`b${blocks.length}`} className="ml-5 list-disc space-y-2.5 text-foreground/85">
          {items}
        </ul>
      ),
    );
    list = [];
  };

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const text = paragraph.join(" ");
    blocks.push(
      <p key={`b${blocks.length}`} className="leading-[1.85] text-foreground/85">
        {inline(text, `p-${blocks.length}`)}
      </p>,
    );
    paragraph = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      flushParagraph();
      continue;
    }
    if (/^(---|\*\*\*)$/.test(line)) {
      flushList();
      flushParagraph();
      blocks.push(<hr key={`b${blocks.length}`} className="my-10 border-border/80" />);
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      flushList();
      flushParagraph();
      const level = heading[1].length;
      const cls =
        level === 1
          ? "mt-12 scroll-mt-28 font-display text-2xl font-semibold leading-tight tracking-[-0.025em] text-foreground sm:text-[1.75rem]"
          : level === 2
            ? "mt-10 scroll-mt-28 font-display text-xl font-semibold leading-snug tracking-[-0.02em] text-foreground sm:text-2xl"
            : "mt-8 scroll-mt-28 font-display text-lg font-semibold leading-snug text-foreground";
      const Tag = (level === 1 ? "h2" : level === 2 ? "h3" : "h4") as "h2";

      let headingId: string | undefined;
      if (level === 1 || level === 2) {
        headingCounter += 1;
        const base = slugifyHeading(heading[2], headingCounter);
        const count = (seenHeadingIds.get(base) ?? 0) + 1;
        seenHeadingIds.set(base, count);
        headingId = count === 1 ? base : `${base}-${count}`;
      }

      blocks.push(
        <Tag
          key={`b${blocks.length}`}
          id={headingId}
          tabIndex={headingId ? -1 : undefined}
          className={cls}
        >
          {inline(heading[2], `h-${blocks.length}`)}
        </Tag>,
      );
      continue;
    }
    if (line.startsWith("> ")) {
      flushList();
      flushParagraph();
      blocks.push(
        <blockquote
          key={`b${blocks.length}`}
          className="rounded-r-xl border-l-2 border-[#3B6300] bg-surface/65 py-3 pl-5 pr-4 text-base italic leading-relaxed text-foreground/90 dark:border-[#C6F432] sm:pl-6 sm:text-[17px]"
        >
          {inline(line.slice(2), `q-${blocks.length}`)}
        </blockquote>,
      );
      continue;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const nextOrdered = Boolean(numbered);
      if (list.length && nextOrdered !== ordered) flushList();
      ordered = nextOrdered;
      list.push((bullet?.[1] ?? numbered?.[1]) as string);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushList();
  flushParagraph();

  return (
    <div className="space-y-6 text-[15.5px] sm:text-[17px] [&>p:first-child]:text-[17px] [&>p:first-child]:leading-[1.8] [&>p:first-child]:text-foreground sm:[&>p:first-child]:text-[18.5px]">
      {blocks.map((b, i) => (
        <Fragment key={i}>{b}</Fragment>
      ))}
    </div>
  );
}
