import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouterState } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  DEFAULT_SOURCE_LANG,
  INSTANT_CORE_GLOSSARY,
  VISITOR_LANG_CACHE_PREFIX,
  getLanguageOption,
  normalizeLanguageCode,
  shouldSkipTranslationText,
  type LanguageOption,
  type VisitorLocaleResolution,
} from "@/lib/i18n-catalog";

export type VisitorI18nContextValue = {
  lang: string;
  option: LanguageOption;
  dir: "ltr" | "rtl";
  source: VisitorLocaleResolution["source"];
  country: string | null;
  autoLang: string;
  translating: boolean;
  ready: boolean;
  setLanguage: (codeOrAuto: string) => Promise<void>;
};

const DEFAULT_OPTION = getLanguageOption(DEFAULT_SOURCE_LANG);

const DEFAULT_CONTEXT: VisitorI18nContextValue = {
  lang: DEFAULT_SOURCE_LANG,
  option: DEFAULT_OPTION,
  dir: "ltr",
  source: "default",
  country: null,
  autoLang: DEFAULT_SOURCE_LANG,
  translating: false,
  ready: false,
  setLanguage: async () => {},
};

const VisitorI18nContext = createContext<VisitorI18nContextValue>(DEFAULT_CONTEXT);

export function useVisitorI18n(): VisitorI18nContextValue {
  return useContext(VisitorI18nContext);
}

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "CODE",
  "PRE",
  "KBD",
  "SAMP",
  "VAR",
  "SVG",
  "MATH",
  "TEXTAREA",
  "OPTION",
  "IFRAME",
  "CANVAS",
  "VIDEO",
  "AUDIO",
]);

const TRANSLATABLE_ATTRS = ["placeholder", "aria-label", "title"] as const;
const MAX_LOCAL_CACHE_ENTRIES = 800;
const BATCH_CHUNK_SIZE = 35;
const MAX_BATCHES_PER_SWEEP = 4;
const SESSION_TOAST_KEY = "ebry.i18n.notified";

type TrackedValue = {
  original: string;
  applied: string | null;
};

const textTracker = new WeakMap<Text, TrackedValue>();
const attrTracker = new WeakMap<Element, Map<string, TrackedValue>>();
const memoryDictionaries = new Map<string, Record<string, string>>();
const failedKeysByLang = new Map<string, Set<string>>();

function isInternalPortalPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();
  if (
    typeof window !== "undefined" &&
    (window.location.hostname === "natagamestore.com" ||
      window.location.hostname.endsWith(".natagamestore.com"))
  ) {
    return true;
  }
  return (
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/as" ||
    lower.startsWith("/as/") ||
    lower === "/see" ||
    lower.startsWith("/see/") ||
    lower === "/nata" ||
    lower.startsWith("/nata/")
  );
}

function getFailedSet(lang: string): Set<string> {
  let set = failedKeysByLang.get(lang);
  if (!set) {
    set = new Set<string>();
    failedKeysByLang.set(lang, set);
  }
  return set;
}

function loadDictionary(lang: string): Record<string, string> {
  const existing = memoryDictionaries.get(lang);
  if (existing) return existing;

  const dict: Record<string, string> = {};
  const glossary = INSTANT_CORE_GLOSSARY[lang];
  if (glossary) {
    Object.assign(dict, glossary);
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(`${VISITOR_LANG_CACHE_PREFIX}${lang}`);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof k === "string" && typeof v === "string" && k.length <= 400 && v.length <= 600) {
              dict[k] = v;
            }
          }
        }
      }
    } catch {
      // Abaikan error storage pada mode privat / kuota penuh.
    }
  }

  memoryDictionaries.set(lang, dict);
  return dict;
}

function persistDictionary(lang: string, dict: Record<string, string>) {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(dict);
    const trimmed =
      entries.length > MAX_LOCAL_CACHE_ENTRIES
        ? Object.fromEntries(entries.slice(entries.length - MAX_LOCAL_CACHE_ENTRIES))
        : dict;
    window.localStorage.setItem(`${VISITOR_LANG_CACHE_PREFIX}${lang}`, JSON.stringify(trimmed));
  } catch {
    // Abaikan error kuota localStorage.
  }
}

function isExcludedElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (
    el.closest(
      '[translate="no"], [data-no-translate], [contenteditable="true"], [data-sonner-toaster], code, pre, svg',
    )
  ) {
    return true;
  }
  return false;
}

function splitWhitespace(value: string): { leading: string; core: string; trailing: string } {
  const match = value.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return { leading: "", core: value.trim(), trailing: "" };
  return { leading: match[1] ?? "", core: match[2] ?? "", trailing: match[3] ?? "" };
}

function restoreDomToOriginal() {
  if (typeof document === "undefined" || !document.body) return;

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    const tracked = textTracker.get(textNode);
    if (tracked && tracked.applied !== null && textNode.nodeValue === tracked.applied) {
      textNode.nodeValue = tracked.original;
      tracked.applied = null;
    }
    node = walker.nextNode();
  }

  const attrSelector = TRANSLATABLE_ATTRS.map((a) => `[${a}]`).join(",");
  const elements = document.body.querySelectorAll(attrSelector);
  for (const el of elements) {
    const map = attrTracker.get(el);
    if (!map) continue;
    for (const [attr, tracked] of map.entries()) {
      if (tracked.applied !== null && el.getAttribute(attr) === tracked.applied) {
        el.setAttribute(attr, tracked.original);
        tracked.applied = null;
      }
    }
  }
}

type PendingTextTarget = {
  kind: "text";
  node: Text;
  tracked: TrackedValue;
  leading: string;
  core: string;
  trailing: string;
};

type PendingAttrTarget = {
  kind: "attr";
  el: Element;
  attr: string;
  tracked: TrackedValue;
  leading: string;
  core: string;
  trailing: string;
};

type PendingTarget = PendingTextTarget | PendingAttrTarget;

function collectAndApplyImmediate(lang: string, dict: Record<string, string>): PendingTarget[] {
  if (typeof document === "undefined" || !document.body) return [];
  const failed = getFailedSet(lang);
  const missing: PendingTarget[] = [];

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    const parent = textNode.parentElement;
    if (parent && !isExcludedElement(parent)) {
      const currentValue = textNode.nodeValue ?? "";
      let tracked = textTracker.get(textNode);
      if (!tracked) {
        tracked = { original: currentValue, applied: null };
        textTracker.set(textNode, tracked);
      } else if (tracked.applied !== null && currentValue !== tracked.applied && currentValue !== tracked.original) {
        // React memperbarui teks node secara dinamis: perbarui sumber aslinya.
        tracked.original = currentValue;
        tracked.applied = null;
      }

      const { leading, core, trailing } = splitWhitespace(tracked.original);
      if (core && !shouldSkipTranslationText(core)) {
        const hit = dict[core];
        if (hit) {
          const nextValue = `${leading}${hit}${trailing}`;
          if (textNode.nodeValue !== nextValue) {
            textNode.nodeValue = nextValue;
          }
          tracked.applied = nextValue;
        } else if (!failed.has(core)) {
          missing.push({ kind: "text", node: textNode, tracked, leading, core, trailing });
        }
      }
    }
    node = walker.nextNode();
  }

  const attrSelector = TRANSLATABLE_ATTRS.map((a) => `[${a}]`).join(",");
  const elements = document.body.querySelectorAll(attrSelector);
  for (const el of elements) {
    if (isExcludedElement(el)) continue;
    let map = attrTracker.get(el);
    for (const attr of TRANSLATABLE_ATTRS) {
      const currentValue = el.getAttribute(attr);
      if (!currentValue) continue;
      if (!map) {
        map = new Map<string, TrackedValue>();
        attrTracker.set(el, map);
      }
      let tracked = map.get(attr);
      if (!tracked) {
        tracked = { original: currentValue, applied: null };
        map.set(attr, tracked);
      } else if (tracked.applied !== null && currentValue !== tracked.applied && currentValue !== tracked.original) {
        tracked.original = currentValue;
        tracked.applied = null;
      }

      const { leading, core, trailing } = splitWhitespace(tracked.original);
      if (!core || shouldSkipTranslationText(core)) continue;
      const hit = dict[core];
      if (hit) {
        const nextValue = `${leading}${hit}${trailing}`;
        if (el.getAttribute(attr) !== nextValue) {
          el.setAttribute(attr, nextValue);
        }
        tracked.applied = nextValue;
      } else if (!failed.has(core)) {
        missing.push({ kind: "attr", el, attr, tracked, leading, core, trailing });
      }
    }
  }

  return missing;
}

function applyResolvedTargets(targets: PendingTarget[], dict: Record<string, string>) {
  for (const target of targets) {
    const translated = dict[target.core];
    if (!translated) continue;
    const nextValue = `${target.leading}${translated}${target.trailing}`;
    if (target.kind === "text") {
      if (!target.node.isConnected) continue;
      const current = target.node.nodeValue ?? "";
      if (current === target.tracked.original || current === target.tracked.applied) {
        target.node.nodeValue = nextValue;
        target.tracked.applied = nextValue;
      }
    } else {
      if (!target.el.isConnected) continue;
      const current = target.el.getAttribute(target.attr) ?? "";
      if (current === target.tracked.original || current === target.tracked.applied) {
        target.el.setAttribute(target.attr, nextValue);
        target.tracked.applied = nextValue;
      }
    }
  }
}

export function VisitorI18nProvider({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [resolved, setResolved] = useState<VisitorLocaleResolution>({
    lang: DEFAULT_SOURCE_LANG,
    dir: "ltr",
    source: "default",
    country: null,
    autoLang: DEFAULT_SOURCE_LANG,
  });
  const [ready, setReady] = useState(false);
  const [translating, setTranslating] = useState(false);

  const activeLangRef = useRef<string>(DEFAULT_SOURCE_LANG);
  const abortRef = useRef<AbortController | null>(null);
  const applyingRef = useRef(false);
  const sweepTimerRef = useRef<number | null>(null);

  const internalPortal = isInternalPortalPath(pathname);
  const effectiveLang =
    internalPortal && resolved.source !== "manual" ? DEFAULT_SOURCE_LANG : resolved.lang;
  const effectiveOption = useMemo(() => getLanguageOption(effectiveLang), [effectiveLang]);

  activeLangRef.current = effectiveLang;

  const setLanguage = useCallback(async (codeOrAuto: string) => {
    const cleaned = codeOrAuto.trim();
    const isAuto = cleaned.toLowerCase() === "auto";
    const normalized = isAuto ? "auto" : normalizeLanguageCode(cleaned);
    if (!normalized) return;

    if (!isAuto) {
      const opt = getLanguageOption(normalized);
      setResolved((prev) => ({
        ...prev,
        lang: opt.code,
        dir: opt.dir,
        source: "manual",
      }));
    }

    try {
      const res = await fetch("/api/public/i18n/locale", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lang: normalized }),
        credentials: "same-origin",
      });
      if (res.ok) {
        const data = (await res.json()) as Partial<VisitorLocaleResolution> & { ok?: boolean };
        if (data.ok && data.lang) {
          const opt = getLanguageOption(data.lang);
          setResolved({
            lang: opt.code,
            dir: opt.dir,
            source: data.source ?? (isAuto ? "geo" : "manual"),
            country: typeof data.country === "string" ? data.country : null,
            autoLang: data.autoLang ? getLanguageOption(data.autoLang).code : opt.code,
          });
        }
      }
    } catch {
      // Tetap pertahankan state optimis saat jaringan sementara terganggu.
    }
  }, []);

  // Deteksi lokasi pengunjung sekali saat boot aplikasi di client (hydration-safe).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/public/i18n/locale", {
          method: "GET",
          credentials: "same-origin",
        });
        if (!res.ok || cancelled) {
          if (!cancelled) setReady(true);
          return;
        }
        const data = (await res.json()) as Partial<VisitorLocaleResolution> & { ok?: boolean };
        if (cancelled || !data.ok || !data.lang) {
          if (!cancelled) setReady(true);
          return;
        }
        const opt = getLanguageOption(data.lang);
        const next: VisitorLocaleResolution = {
          lang: opt.code,
          dir: opt.dir,
          source: data.source ?? "default",
          country: typeof data.country === "string" ? data.country : null,
          autoLang: data.autoLang ? getLanguageOption(data.autoLang).code : opt.code,
        };
        setResolved(next);
        setReady(true);

        const skipNotice = isInternalPortalPath(window.location.pathname);
        if (
          !skipNotice &&
          next.lang !== DEFAULT_SOURCE_LANG &&
          (next.source === "geo" || next.source === "browser")
        ) {
          try {
            if (window.sessionStorage.getItem(SESSION_TOAST_KEY) !== "1") {
              window.sessionStorage.setItem(SESSION_TOAST_KEY, "1");
              const countryBadge = next.country ? ` (${next.country})` : "";
              toast(`${opt.nativeName}${countryBadge}`, {
                description:
                  opt.code === "en"
                    ? "Language adjusted automatically to your location."
                    : `${opt.englishName} · Auto`,
                duration: 5000,
                action: {
                  label: "Bahasa Indonesia",
                  onClick: () => {
                    void setLanguage(DEFAULT_SOURCE_LANG);
                  },
                },
              });
            }
          } catch {
            // Abaikan error sessionStorage.
          }
        }
      } catch {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [setLanguage]);

  // Sinkronisasi atribut <html lang> dan <html dir> di client tanpa menyentuh SSR root shell.
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = effectiveOption.code;
    document.documentElement.dir = effectiveOption.dir;
  }, [effectiveOption.code, effectiveOption.dir]);

  const runTranslationSweep = useCallback(async (targetLang: string) => {
    if (typeof document === "undefined" || !document.body) return;

    abortRef.current?.abort();
    abortRef.current = null;

    if (targetLang === DEFAULT_SOURCE_LANG) {
      applyingRef.current = true;
      try {
        restoreDomToOriginal();
      } finally {
        applyingRef.current = false;
      }
      setTranslating(false);
      return;
    }

    const dict = loadDictionary(targetLang);
    applyingRef.current = true;
    let missing: PendingTarget[] = [];
    try {
      missing = collectAndApplyImmediate(targetLang, dict);
    } finally {
      applyingRef.current = false;
    }

    if (missing.length === 0) {
      setTranslating(false);
      return;
    }

    const uniqueTexts: string[] = [];
    const seen = new Set<string>();
    for (const item of missing) {
      if (!seen.has(item.core)) {
        seen.add(item.core);
        uniqueTexts.push(item.core);
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setTranslating(true);

    const failed = getFailedSet(targetLang);
    let dirty = false;

    try {
      const totalChunks = Math.min(
        MAX_BATCHES_PER_SWEEP,
        Math.ceil(uniqueTexts.length / BATCH_CHUNK_SIZE),
      );

      for (let i = 0; i < totalChunks; i++) {
        if (controller.signal.aborted || activeLangRef.current !== targetLang) break;
        const batch = uniqueTexts.slice(i * BATCH_CHUNK_SIZE, (i + 1) * BATCH_CHUNK_SIZE);
        if (batch.length === 0) break;

        const res = await fetch("/api/public/i18n/translate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ lang: targetLang, texts: batch }),
          credentials: "same-origin",
          signal: controller.signal,
        });

        if (!res.ok) {
          if (res.status === 429 || res.status === 503) break;
          for (const t of batch) failed.add(t);
          continue;
        }

        const data = (await res.json()) as {
          ok?: boolean;
          translations?: Record<string, string>;
        };
        if (controller.signal.aborted || activeLangRef.current !== targetLang) break;

        const map = data.translations ?? {};
        for (const t of batch) {
          const tr = map[t];
          if (typeof tr === "string" && tr.trim()) {
            dict[t] = tr.trim();
            dirty = true;
          } else {
            failed.add(t);
          }
        }

        applyingRef.current = true;
        try {
          applyResolvedTargets(missing, dict);
        } finally {
          applyingRef.current = false;
        }
      }

      if (dirty) {
        persistDictionary(targetLang, dict);
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        // Biarkan teks sumber asli tampil utuh saat offline / error sementara.
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setTranslating(false);
      }
    }
  }, []);

  // Jalankan sweep saat bahasa atau halaman berubah, plus MutationObserver terdebounce.
  useEffect(() => {
    if (typeof document === "undefined" || !document.body) return;

    const scheduleSweep = (delayMs: number) => {
      if (sweepTimerRef.current !== null) {
        window.clearTimeout(sweepTimerRef.current);
      }
      sweepTimerRef.current = window.setTimeout(() => {
        sweepTimerRef.current = null;
        void runTranslationSweep(effectiveLang);
      }, delayMs);
    };

    if (effectiveLang === DEFAULT_SOURCE_LANG) {
      void runTranslationSweep(DEFAULT_SOURCE_LANG);
      return () => {
        if (sweepTimerRef.current !== null) {
          window.clearTimeout(sweepTimerRef.current);
          sweepTimerRef.current = null;
        }
      };
    }

    scheduleSweep(60);

    const observer = new MutationObserver((mutations) => {
      if (applyingRef.current) return;
      for (const m of mutations) {
        if (m.type === "childList" && m.addedNodes.length > 0) {
          scheduleSweep(240);
          return;
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (sweepTimerRef.current !== null) {
        window.clearTimeout(sweepTimerRef.current);
        sweepTimerRef.current = null;
      }
      abortRef.current?.abort();
    };
  }, [effectiveLang, pathname, runTranslationSweep]);

  const contextValue = useMemo<VisitorI18nContextValue>(
    () => ({
      lang: effectiveOption.code,
      option: effectiveOption,
      dir: effectiveOption.dir,
      source: resolved.source,
      country: resolved.country,
      autoLang: resolved.autoLang,
      translating,
      ready,
      setLanguage,
    }),
    [effectiveOption, resolved.source, resolved.country, resolved.autoLang, translating, ready, setLanguage],
  );

  return (
    <VisitorI18nContext.Provider value={contextValue}>
      {children}
    </VisitorI18nContext.Provider>
  );
}
