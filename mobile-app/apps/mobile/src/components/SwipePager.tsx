import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

type WebScrollElement = {
  scrollLeft: number;
  clientWidth: number;
  style?: Record<string, string>;
  setAttribute?: (name: string, value: string) => void;
  addEventListener: (type: string, listener: (e: any) => void, options?: any) => void;
  removeEventListener: (type: string, listener: (e: any) => void, options?: any) => void;
  scrollTo: (opts: { left: number; behavior?: "smooth" | "auto" }) => void;
};

/**
 * Resolve underlying DOM scrollable node from a React Native Web ScrollView ref.
 */
export function resolveWebScrollNode(ref: ScrollView | null): WebScrollElement | null {
  if (Platform.OS !== "web" || !ref) return null;
  const anyRef = ref as any;
  const node =
    (typeof anyRef.getScrollableNode === "function" ? anyRef.getScrollableNode() : null) ??
    anyRef._scrollNode ??
    anyRef;
  if (node && typeof node.addEventListener === "function" && typeof node.scrollLeft === "number") {
    return node as WebScrollElement;
  }
  return null;
}

/**
 * Mengaktifkan geser horizontal berbasis mouse-drag pada preview web (desktop Chrome)
 * sambil menjaga touch swipe & trackpad native 120fps tidak terganggu.
 * `stopOuterPager` menandai kontainer agar tidak bertabrakan dengan SwipePager terluar.
 */
export function useWebHorizontalDrag(
  scrollRef: React.RefObject<ScrollView | null>,
  opts?: {
    stopOuterPager?: boolean;
    snapStep?: number;
    maxIndex?: number;
    onSnapIndex?: (nextIdx: number) => void;
    disabled?: boolean;
  },
) {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    if (Platform.OS !== "web" || opts?.disabled) return;
    const node = resolveWebScrollNode(scrollRef.current);
    if (!node) return;

    if (opts?.stopOuterPager) {
      node.setAttribute?.("data-swipe-stop", "1");
    }

    const win = globalThis as any;
    let pointerActive = false;
    let startX = 0;
    let startY = 0;
    let startScrollLeft = 0;
    let startTime = 0;
    let lock: "h" | "v" | null = null;
    let dragged = false;
    let suppressNextClickUntil = 0;

    const onPointerDown = (e: any) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      // Jangan bajak klik pada input teks atau elemen swipe bersarang
      const tag = String(e.target?.tagName ?? "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!optsRef.current?.stopOuterPager && e.target?.closest?.('[data-swipe-stop="1"]')) {
        return;
      }
      pointerActive = true;
      startX = e.clientX;
      startY = e.clientY;
      startScrollLeft = node.scrollLeft;
      startTime = Date.now();
      lock = null;
      dragged = false;
    };

    const onPointerMove = (e: any) => {
      if (!pointerActive) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!lock) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          lock = "h";
          if (node.style) {
            node.style.userSelect = "none";
            node.style.cursor = "grabbing";
          }
        } else {
          lock = "v";
          pointerActive = false;
          return;
        }
      }

      if (lock === "h") {
        dragged = true;
        node.scrollLeft = startScrollLeft - dx;
      }
    };

    const finishDrag = (e: any) => {
      if (!pointerActive) return;
      pointerActive = false;
      if (node.style) {
        node.style.userSelect = "";
        node.style.cursor = "";
      }

      if (!dragged) return;
      suppressNextClickUntil = Date.now() + 260;

      const step = optsRef.current?.snapStep;
      const maxIdx = optsRef.current?.maxIndex;
      if (step && step > 0 && typeof maxIdx === "number") {
        const dx = e.clientX - startX;
        const dt = Math.max(16, Date.now() - startTime);
        const velocity = dx / dt;
        const startIdx = Math.round(startScrollLeft / step);
        let nextIdx = startIdx;
        if (dx < -step * 0.16 || velocity < -0.35) {
          nextIdx = Math.min(maxIdx, startIdx + 1);
        } else if (dx > step * 0.16 || velocity > 0.35) {
          nextIdx = Math.max(0, startIdx - 1);
        }
        node.scrollTo({ left: nextIdx * step, behavior: "smooth" });
        optsRef.current?.onSnapIndex?.(nextIdx);
      }
    };

    const onClickCapture = (e: any) => {
      if (Date.now() < suppressNextClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onDragStart = (e: any) => {
      e.preventDefault();
    };

    node.addEventListener("pointerdown", onPointerDown);
    node.addEventListener("click", onClickCapture, true);
    node.addEventListener("dragstart", onDragStart);
    win.addEventListener?.("pointermove", onPointerMove);
    win.addEventListener?.("pointerup", finishDrag);
    win.addEventListener?.("pointercancel", finishDrag);

    return () => {
      node.removeEventListener("pointerdown", onPointerDown);
      node.removeEventListener("click", onClickCapture, true);
      node.removeEventListener("dragstart", onDragStart);
      win.removeEventListener?.("pointermove", onPointerMove);
      win.removeEventListener?.("pointerup", finishDrag);
      win.removeEventListener?.("pointercancel", finishDrag);
    };
  }, [scrollRef, opts?.disabled, opts?.stopOuterPager]);
}

export interface SwipePagerProps {
  pageCount: number;
  index: number;
  onIndexChange: (nextIndex: number) => void;
  /** Animated.Value bernilai kontinu 0..(pageCount-1) untuk menggerakkan indikator tab 1:1 */
  progress?: Animated.Value;
  renderPage: (pageIndex: number, pageWidth: number, isActive: boolean) => React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Horizontal Swipe Pager 60/120fps yang konsisten di Android/iOS (native paging)
 * maupun preview desktop Expo Web (mouse drag + trackpad + snap halus).
 * Lebar halaman selalu diukur dari `onLayout` kontainer (aman untuk bingkai 430px maupun tablet).
 */
export function SwipePager({
  pageCount,
  index,
  onIndexChange,
  progress,
  renderPage,
  style,
}: SwipePagerProps) {
  const scrollRef = useRef<ScrollView>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const [mountedPages, setMountedPages] = useState<Set<number>>(() => new Set([index]));
  const lastProgrammaticIdxRef = useRef(index);
  const programmaticUntilRef = useRef(0);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pastikan halaman aktif dan tetangga kiri/kanannya sudah ter-mount agar swipe tidak pernah blank
  useEffect(() => {
    setMountedPages((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const candidate of [index - 1, index, index + 1]) {
        if (candidate >= 0 && candidate < pageCount && !next.has(candidate)) {
          next.add(candidate);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [index, pageCount]);

  // Sinkronkan posisi scroll ketika tab ditekan secara eksplisit
  useEffect(() => {
    if (pageWidth <= 0) return;
    if (lastProgrammaticIdxRef.current === index) return;
    lastProgrammaticIdxRef.current = index;
    programmaticUntilRef.current = Date.now() + 480;
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    scrollRef.current?.scrollTo({ x: index * pageWidth, animated: true });
    if (progress) {
      Animated.spring(progress, {
        toValue: index,
        speed: 26,
        bounciness: 0,
        useNativeDriver: true,
      }).start();
    }
  }, [index, pageWidth, progress]);

  // Set posisi awal tepat saat lebar terukur pertama kali
  const initializedRef = useRef(false);
  useEffect(() => {
    if (pageWidth > 0 && !initializedRef.current) {
      initializedRef.current = true;
      if (index > 0) {
        scrollRef.current?.scrollTo({ x: index * pageWidth, animated: false });
      }
      progress?.setValue(index);
    }
  }, [index, pageWidth, progress]);

  useEffect(
    () => () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    },
    [],
  );

  const commitPage = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(pageCount - 1, nextIdx));
      lastProgrammaticIdxRef.current = clamped;
      if (clamped !== index) {
        onIndexChange(clamped);
      }
    },
    [index, onIndexChange, pageCount],
  );

  useWebHorizontalDrag(scrollRef, {
    stopOuterPager: false,
    snapStep: pageWidth,
    maxIndex: pageCount - 1,
    onSnapIndex: commitPage,
    disabled: pageWidth <= 0,
  });

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (pageWidth <= 0) return;
      const x = e.nativeEvent.contentOffset.x;
      const frac = Math.max(0, Math.min(pageCount - 1, x / pageWidth));
      progress?.setValue(frac);

      if (Platform.OS === "web") {
        if (Date.now() < programmaticUntilRef.current) return;
        if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
        settleTimerRef.current = setTimeout(() => {
          if (Date.now() < programmaticUntilRef.current) return;
          const snapped = Math.round(x / pageWidth);
          commitPage(snapped);
        }, 140);
      }
    },
    [commitPage, pageCount, pageWidth, progress],
  );

  const handleMomentumEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (pageWidth <= 0) return;
      const next = Math.round(e.nativeEvent.contentOffset.x / pageWidth);
      commitPage(next);
    },
    [commitPage, pageWidth],
  );

  return (
    <View
      style={[styles.host, style]}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0 && w !== pageWidth) setPageWidth(w);
      }}
    >
      {pageWidth > 0 ? (
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          directionalLockEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={handleScroll}
          onMomentumScrollEnd={handleMomentumEnd}
          keyboardShouldPersistTaps="handled"
          style={styles.scroll}
        >
          {Array.from({ length: pageCount }, (_, i) => (
            <View key={i} style={{ width: pageWidth, flex: 1 }}>
              {mountedPages.has(i) ? renderPage(i, pageWidth, i === index) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
    overflow: "hidden",
  },
  scroll: {
    flex: 1,
  },
});
