import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";

const BATCH_LIMIT = 60;
const LOOKUP_MS = 12_000;
const LOOKUP_DEBOUNCE_MS = 180;
// Paired with the minimum remaining validity in threads_online_members.
const DISPLAY_MS = 16_000;
const RENEW_MS = 18_000;

function subscribeToForeground(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    document.removeEventListener("visibilitychange", notify);
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

const getForeground = () => document.visibilityState === "visible" && navigator.onLine;

type ObserveAuthor = (element: Element, id: string) => () => void;
type OnlineView = {
  observe: ObserveAuthor;
  online: ReadonlySet<string>;
  sharing: boolean | undefined;
  preferenceError: boolean;
  unavailable: boolean;
  saveError: boolean;
  saving: boolean;
  save: (share: boolean) => void;
  retry: () => void;
};

const OnlineContext = createContext<OnlineView | null>(null);
const EMPTY = new Set<string>();

export function ThreadsOnlineProvider({
  userId,
  children,
  broadcast = true,
}: {
  userId: string;
  children: ReactNode;
  broadcast?: boolean;
}) {
  const queryClient = useQueryClient();
  const active = useSyncExternalStore(subscribeToForeground, getForeground, () => false);
  const preferenceKey = ["threads-online-preference", userId] as const;
  const preference = useQuery<boolean, { code?: string; message: string }>({
    queryKey: preferenceKey,
    enabled: active,
    staleTime: 0,
    refetchInterval: active ? 60_000 : false,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("threads_online_preference").abortSignal(signal);
      if (error) throw error;
      return data;
    },
  });
  const {
    mutate: save,
    isPending: saving,
    isError: saveError,
  } = useMutation({
    onMutate: () => queryClient.cancelQueries({ queryKey: preferenceKey }),
    mutationFn: async (share: boolean) => {
      const { data, error } = await supabase.rpc("threads_set_online_preference", {
        p_share: share,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (sharing) => queryClient.setQueryData(preferenceKey, sharing),
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: preferenceKey });
    },
  });

  const [ids, setIds] = useState<string[]>([]);
  const observer = useRef<IntersectionObserver | null>(null);
  const members = useRef(new Map<Element, string>());
  const visible = useRef(new Set<Element>());
  const updateIds = useCallback(() => {
    const next = [...new Set([...visible.current].map((el) => members.current.get(el)!))]
      .slice(0, BATCH_LIMIT)
      .sort();
    setIds((prev) => (prev.join(",") === next.join(",") ? prev : next));
  }, []);
  const observe = useCallback<ObserveAuthor>(
    (el, id) => {
      members.current.set(el, id);
      if (typeof IntersectionObserver !== "undefined") {
        observer.current ??= new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (!members.current.has(entry.target)) continue;
            if (entry.isIntersecting) visible.current.add(entry.target);
            else visible.current.delete(entry.target);
          }
          updateIds();
        });
        observer.current.observe(el);
      } else {
        visible.current.add(el);
        updateIds();
      }
      return () => {
        observer.current?.unobserve(el);
        members.current.delete(el);
        if (visible.current.delete(el)) updateIds();
        if (!members.current.size) {
          observer.current?.disconnect();
          observer.current = null;
        }
      };
    },
    [updateIds],
  );

  const sharing = preference.isError ? undefined : preference.data;
  const mayRenew = broadcast && active && sharing === true && !saving;
  useEffect(() => {
    if (!mayRenew) return;
    const controller = new AbortController();
    let busy = false;
    const renew = async () => {
      if (busy || !getForeground()) return;
      busy = true;
      try {
        const { data, error } = await supabase
          .rpc("threads_renew_online")
          .abortSignal(controller.signal);
        if (!controller.signal.aborted && !error && data === false) {
          void queryClient.invalidateQueries({ queryKey: ["threads-online-preference", userId] });
        }
      } catch {
        // The lease expires on its own; resume on the next heartbeat.
      } finally {
        busy = false;
      }
    };
    void renew();
    const timer = window.setInterval(() => void renew(), RENEW_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [mayRenew, queryClient, userId]);

  const requestKey = ids.join(",");
  const [leases, setLeases] = useState<ReadonlyMap<string, number>>(() => new Map());
  useEffect(() => {
    if (!active || !requestKey) {
      setLeases((prev) => (prev.size ? new Map() : prev));
      return;
    }
    const requested = requestKey.split(",");
    const controller = new AbortController();
    const saveResult = (online: string[], expiresAt: number) => {
      if (controller.signal.aborted) return;
      setLeases(() => {
        const next = new Map<string, number>();
        if (expiresAt > performance.now()) {
          for (const id of online) next.set(id, expiresAt);
        }
        return next;
      });
    };
    let busy = false;
    const read = async () => {
      if (busy || !getForeground()) return;
      busy = true;
      const started = performance.now();
      try {
        const { data, error } = await supabase
          .rpc("threads_online_members", { p_ids: requested })
          .abortSignal(controller.signal);
        saveResult(error ? [] : (data ?? []), started + DISPLAY_MS);
      } catch {
        saveResult([], 0);
      } finally {
        busy = false;
      }
    };
    const initial = window.setTimeout(() => void read(), LOOKUP_DEBOUNCE_MS);
    const timer = window.setInterval(() => void read(), LOOKUP_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.clearTimeout(initial);
    };
  }, [active, requestKey]);

  useEffect(() => {
    if (!leases.size) return;
    const remaining = Math.min(...leases.values()) - performance.now();
    const timer = window.setTimeout(() => setLeases(new Map()), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [leases]);

  const online = useMemo(() => {
    if (!active || !leases.size) return EMPTY;
    const nextIds = ids.filter(
      (id) => leases.has(id) && (id !== userId || (sharing && !saving)),
    );
    return nextIds.length ? new Set(nextIds) : EMPTY;
  }, [active, ids, leases, saving, sharing, userId]);

  const { refetch } = preference;
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);

  const preferenceError = preference.isError;
  const unavailable =
    preference.error?.code === "PGRST202" || preference.error?.code === "42883";

  const contextValue = useMemo<OnlineView>(
    () => ({
      observe,
      online,
      sharing,
      preferenceError,
      unavailable,
      saveError,
      saving,
      save,
      retry,
    }),
    [observe, online, preferenceError, retry, save, saveError, saving, sharing, unavailable],
  );

  return <OnlineContext.Provider value={contextValue}>{children}</OnlineContext.Provider>;
}

export const threadsOnlineRing =
  "ring-2 ring-green-700 ring-offset-2 ring-offset-card dark:ring-green-400";

export function useThreadsOnlineAvatar(authorId: string | undefined) {
  const context = useContext(OnlineContext);
  const observe = context?.observe;
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (observe && ref.current && authorId) return observe(ref.current, authorId);
  }, [authorId, observe]);
  return { ref, online: Boolean(authorId && context?.online.has(authorId)) };
}

export function ThreadsOnlineSetting() {
  const context = useContext(OnlineContext);
  const descId = useId();
  const switchId = useId();
  if (!context) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
      <div className="min-w-0 basis-48 flex-1">
        <label htmlFor={switchId} className="text-sm font-semibold text-foreground">
          Tampilkan status Online
        </label>
        <p id={descId} className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          Anggota Teras yang masuk akan melihat indikator hijau di foto profil Anda saat aktif di
          Teras.
        </p>
      </div>
      {context.preferenceError ? (
        context.unavailable ? null : (
          <button
            type="button"
            onClick={context.retry}
            className="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring"
          >
            Coba lagi
          </button>
        )
      ) : context.sharing === undefined ? (
        <p role="status" className="text-xs text-muted-foreground">
          Memuat status…
        </p>
      ) : (
        <Switch
          id={switchId}
          aria-describedby={descId}
          checked={context.sharing}
          disabled={context.saving}
          onCheckedChange={context.save}
          className="relative shrink-0 before:absolute before:inset-y-[-0.75rem] before:inset-x-[-0.25rem]"
        />
      )}
      {context.saving ? (
        <p className="w-full text-xs" role="status">
          Menyimpan…
        </p>
      ) : null}
      {context.preferenceError || context.saveError ? (
        <p className="w-full text-sm text-muted-foreground" role="alert">
          {context.preferenceError
            ? context.unavailable
              ? "Status Online belum tersedia di server ini."
              : "Status Online tidak dapat dimuat."
            : "Status Online gagal disimpan. Coba ubah lagi."}
        </p>
      ) : null}
    </div>
  );
}
