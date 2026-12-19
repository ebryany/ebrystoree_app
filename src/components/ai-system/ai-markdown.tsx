import { useState, type ReactNode } from "react";
import { Check, Copy } from "@/components/icons/lucide-compat";
import { cn, safeExternalHref, safeInternalPath } from "@/lib/utils";
import { getPublicWebsiteHref } from "@/lib/portal-domains";

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* abaikan bila clipboard dibatasi browser */
    }
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-border bg-muted/60 dark:bg-muted/35">
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2 text-xs text-muted-foreground">
        <span className="font-mono font-medium">{language || "teks"}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Tersalin</span>
            </>
          ) : (
            <>
              <Copy className="size-3.5" aria-hidden="true" />
              <span>Salin</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed text-foreground">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
}

const INLINE_TOKEN_RE =
  /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(([^)\s]+)\))/g;

function renderSafeLink(label: string, rawHref: string, key: string): ReactNode {
  const external = safeExternalHref(rawHref);
  if (external) {
    return (
      <a
        key={key}
        href={external}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
      >
        {label}
      </a>
    );
  }
  const internal = safeInternalPath(rawHref);
  if (internal && !internal.startsWith("/as/")) {
    return (
      <a
        key={key}
        href={getPublicWebsiteHref(internal)}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
      >
        {label}
      </a>
    );
  }
  return <span key={key}>{label}</span>;
}

function renderInline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_TOKEN_RE.lastIndex = 0;

  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${prefix}-${match.index}`;
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded border border-border/70 bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("[")) {
      const closeBracket = token.indexOf("](");
      const label = closeBracket > 1 ? token.slice(1, closeBracket) : token;
      const href = match[2] ?? "";
      nodes.push(renderSafeLink(label, href, key));
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

type Block =
  | { type: "code"; lang: string; content: string }
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "quote"; lines: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" }
  | { type: "p"; lines: string[] };

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function parseMarkdownBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", lang, content: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "quote", lines: qLines });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith("> ")
    ) {
      pLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: "p", lines: pLines });
  }

  return blocks;
}

/**
 * Renderer Markdown murni berbasis elemen React tanpa injeksi HTML mentah
 * agar output LLM aman dari XSS dan gambar eksfiltrasi eksternal.
 */
export function AiMarkdown({ content, className }: { content: string; className?: string }) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className={cn("space-y-2.5 text-sm leading-7 text-foreground break-words", className)}>
      {blocks.map((block, idx) => {
        const key = `b-${idx}`;
        switch (block.type) {
          case "code":
            return <CodeBlock key={key} language={block.lang} code={block.content} />;
          case "hr":
            return <hr key={key} className="my-4 border-border" />;
          case "heading":
            if (block.level === 1) {
              return (
                <h2 key={key} className="pt-2 font-display text-base font-bold tracking-tight text-foreground">
                  {renderInline(block.text, key)}
                </h2>
              );
            }
            if (block.level === 2) {
              return (
                <h3 key={key} className="pt-1.5 font-display text-[15px] font-semibold text-foreground">
                  {renderInline(block.text, key)}
                </h3>
              );
            }
            return (
              <h4 key={key} className="pt-1 text-sm font-semibold text-foreground">
                {renderInline(block.text, key)}
              </h4>
            );
          case "quote":
            return (
              <blockquote
                key={key}
                className="border-l-2 border-primary/50 bg-muted/40 py-1.5 pl-3.5 pr-3 text-sm text-muted-foreground"
              >
                {block.lines.map((l, li) => (
                  <p key={`${key}-q-${li}`}>{renderInline(l, `${key}-q-${li}`)}</p>
                ))}
              </blockquote>
            );
          case "ul":
            return (
              <ul key={key} className="list-disc space-y-1 pl-5">
                {block.items.map((item, li) => (
                  <li key={`${key}-u-${li}`}>{renderInline(item, `${key}-u-${li}`)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} className="list-decimal space-y-1 pl-5">
                {block.items.map((item, li) => (
                  <li key={`${key}-o-${li}`}>{renderInline(item, `${key}-o-${li}`)}</li>
                ))}
              </ol>
            );
          case "table":
            return (
              <div key={key} className="my-3 overflow-x-auto rounded-lg border border-border">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      {block.headers.map((h, hi) => (
                        <th key={`${key}-th-${hi}`} className="px-3 py-2 font-semibold text-foreground">
                          {renderInline(h, `${key}-th-${hi}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {block.rows.map((row, ri) => (
                      <tr key={`${key}-tr-${ri}`} className="bg-card">
                        {row.map((cell, ci) => (
                          <td key={`${key}-td-${ri}-${ci}`} className="px-3 py-2 text-foreground/90">
                            {renderInline(cell, `${key}-td-${ri}-${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "p":
            return (
              <p key={key} className="whitespace-pre-wrap">
                {block.lines.map((line, li) => (
                  <span key={`${key}-p-${li}`}>
                    {li > 0 ? <br /> : null}
                    {renderInline(line, `${key}-p-${li}`)}
                  </span>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}
