import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "@/components/icons/lucide-compat";

import type { HomePillarKey } from "@/components/home/hero";
import { cn } from "@/lib/utils";

const PILLAR_TINT: Record<HomePillarKey, { light: string; dark: string }> = {
  teras: { light: "#0d6b70", dark: "#46d0d5" },
  marketplace: { light: "#155f75", dark: "#63d2e8" },
  chat: { light: "#0f6e5b", dark: "#52d9ab" },
};

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScroll;
  uniform vec2 uMouse;
  varying vec2 vUv;
  varying float vElevation;

  void main() {
    vUv = uv;
    vec3 pos = position;

    float phase = uTime * 0.45 + uScroll * 3.8;
    float waveA = sin(pos.x * 0.72 + phase) * 0.42;
    float waveB = cos(pos.y * 0.85 - phase * 0.75) * 0.34;
    float waveC = sin((pos.x + pos.y) * 0.45 + phase * 0.55) * 0.24;

    float distMouse = length(uv - uMouse);
    float ripple = exp(-distMouse * 3.4) * 0.38;

    pos.z += waveA + waveB + waveC + ripple;
    vElevation = pos.z;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform vec3 uStrokeColor;
  uniform vec3 uWarmAccent;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vElevation;

  void main() {
    // Soft radial mask so the 3D mesh dissolves organically with ZERO rectangular box edge
    vec2 centered = (vUv - 0.5) * 2.0;
    float radial = 1.0 - smoothstep(0.32, 1.0, length(centered));

    float crest = smoothstep(-0.6, 0.9, vElevation);
    vec3 col = mix(uStrokeColor, uWarmAccent, pow(crest, 2.2) * 0.42);
    float alpha = radial * uOpacity * (0.35 + 0.65 * crest);

    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Permukaan gelombang 3D Three.js transparan (alpha: true) tanpa kotak gelap.
 * Menyatu langsung ke kanvas terang maupun gelap halaman Ebrystore dan bergerak
 * mengikuti posisi scroll halaman serta kursor pengguna.
 */
export function EbryWebglSurface({
  activePillar = "teras",
  showPauseControl = true,
  className,
}: {
  activePillar?: HomePillarKey;
  showPauseControl?: boolean;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);

  const pillarRef = useRef<HomePillarKey>(activePillar);
  pillarRef.current = activePillar;

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const visibleRef = useRef(true);
  const mouseRef = useRef({ tx: 0.5, ty: 0.5, cx: 0.5, cy: 0.5 });
  const scrollRef = useRef({ target: 0, current: 0 });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) setPaused(true);
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setPaused(true);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || typeof window === "undefined") return;

    // Skip downloading Three.js (736 KB) on data-saver or reduced-motion preferences
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || navConn?.saveData) return;

    let disposed = false;
    let initialized = false;
    let rafId = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let geometry: import("three").PlaneGeometry | null = null;
    let material: import("three").ShaderMaterial | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let intersectionObserver: IntersectionObserver | null = null;
    let mountObserver: IntersectionObserver | null = null;
    let cleanupListeners: (() => void) | null = null;

    async function init() {
      if (initialized || disposed) return;
      initialized = true;
      const container = hostRef.current;
      const targetCanvas = canvasRef.current;
      if (!container || !targetCanvas) return;

      let THREE: typeof import("three");
      try {
        THREE = await import("three");
      } catch {
        return;
      }
      if (disposed) return;

      try {
        renderer = new THREE.WebGLRenderer({
          canvas: targetCanvas,
          alpha: true,
          antialias: true,
          powerPreference: "low-power",
        });
      } catch {
        return;
      }

      const activeRenderer = renderer;
      activeRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      activeRenderer.outputColorSpace = THREE.SRGBColorSpace;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 50);
      camera.position.set(0, -1.5, 6.2);
      camera.lookAt(0, 0.2, 0);

      const isDark = () => document.documentElement.classList.contains("dark");
      const getTint = () => {
        const entry = PILLAR_TINT[pillarRef.current] ?? PILLAR_TINT.teras;
        return isDark() ? entry.dark : entry.light;
      };

      const strokeColor = new THREE.Color(getTint());
      const targetColor = new THREE.Color(getTint());
      const warmAccent = new THREE.Color("#c8922a");
      const mouse = new THREE.Vector2(0.5, 0.5);

      geometry = new THREE.PlaneGeometry(11.5, 7.2, 46, 30);
      material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uScroll: { value: 0 },
          uMouse: { value: mouse },
          uStrokeColor: { value: strokeColor },
          uWarmAccent: { value: warmAccent },
          uOpacity: { value: isDark() ? 0.34 : 0.24 },
        },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        wireframe: true,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.rotation.x = -0.68;
      scene.add(mesh);

      function syncSize() {
        const el = hostRef.current;
        if (!el || !renderer) return;
        const rect = el.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }

      function computeScrollProgress() {
        const el = hostRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || 1;
        const progress = (vh - rect.top) / (vh + rect.height);
        scrollRef.current.target = Math.max(0, Math.min(1, progress));
      }

      syncSize();
      computeScrollProgress();

      let elapsed = 1.2;
      let lastNow = performance.now();

      function renderFrame(dt: number, advance: boolean) {
        if (!material) return;
        if (advance) elapsed += dt;

        targetColor.set(getTint());
        strokeColor.lerp(targetColor, advance ? 0.08 : 0.4);
        material.uniforms.uOpacity.value = isDark() ? 0.32 : 0.22;

        const m = mouseRef.current;
        m.cx = THREE.MathUtils.lerp(m.cx, m.tx, 0.06);
        m.cy = THREE.MathUtils.lerp(m.cy, m.ty, 0.06);
        mouse.set(m.cx, m.cy);

        const sc = scrollRef.current;
        sc.current = THREE.MathUtils.lerp(sc.current, sc.target, 0.1);

        mesh.rotation.z = (sc.current - 0.5) * 0.28 + (m.cx - 0.5) * 0.12;
        mesh.rotation.x = -0.68 + (sc.current - 0.5) * 0.18;

        material.uniforms.uTime.value = elapsed;
        material.uniforms.uScroll.value = sc.current;
        activeRenderer.render(scene, camera);
      }

      renderFrame(0, false);
      setReady(true);

      function loop(now: number) {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
        lastNow = now;
        if (visibleRef.current && !document.hidden && !pausedRef.current) {
          renderFrame(dt, true);
        }
        rafId = window.requestAnimationFrame(loop);
      }
      rafId = window.requestAnimationFrame(loop);

      const finePointer = window.matchMedia("(pointer: fine)").matches;
      const onPointerMove = (e: PointerEvent) => {
        if (!finePointer || pausedRef.current || !visibleRef.current) return;
        const rect = container.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = (e.clientX - rect.left) / rect.width;
        const ny = 1 - (e.clientY - rect.top) / rect.height;
        if (nx >= -0.25 && nx <= 1.25 && ny >= -0.25 && ny <= 1.25) {
          mouseRef.current.tx = Math.max(0, Math.min(1, nx));
          mouseRef.current.ty = Math.max(0, Math.min(1, ny));
        }
      };
      const onScroll = () => {
        if (!visibleRef.current) return;
        computeScrollProgress();
      };
      const onContextLost = (e: Event) => {
        e.preventDefault();
        setReady(false);
      };
      const onVisibility = () => {
        if (!document.hidden) lastNow = performance.now();
      };

      targetCanvas.addEventListener("webglcontextlost", onContextLost);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("scroll", onScroll, { passive: true });
      if (finePointer) {
        window.addEventListener("pointermove", onPointerMove, { passive: true });
      }

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          syncSize();
          if (pausedRef.current) renderFrame(0, false);
        });
        resizeObserver.observe(container);
      }

      const onContentVisibilityChange = (event: Event) => {
        const skipped = Boolean((event as Event & { skipped?: boolean }).skipped);
        visibleRef.current = !skipped;
        if (!skipped) {
          computeScrollProgress();
          lastNow = performance.now();
        }
      };

      const supportsContentVisibility =
        "contentVisibility" in document.documentElement.style;
      if (supportsContentVisibility) {
        container.addEventListener("contentvisibilityautostatechange", onContentVisibilityChange);
      }

      if (typeof IntersectionObserver !== "undefined") {
        intersectionObserver = new IntersectionObserver(
          (entries) => {
            visibleRef.current = entries.some((entry) => entry.isIntersecting);
            if (visibleRef.current) {
              computeScrollProgress();
              lastNow = performance.now();
            }
          },
          { threshold: 0.02 },
        );
        intersectionObserver.observe(container);
      }

      cleanupListeners = () => {
        if (supportsContentVisibility) {
          container.removeEventListener(
            "contentvisibilityautostatechange",
            onContentVisibilityChange,
          );
        }
        targetCanvas.removeEventListener("webglcontextlost", onContextLost);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("scroll", onScroll);
        if (finePointer) {
          window.removeEventListener("pointermove", onPointerMove);
        }
      };
    }

    // Defer importing Three.js until the host container approaches the viewport (rootMargin 200px)
    if (typeof IntersectionObserver !== "undefined") {
      mountObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            mountObserver?.disconnect();
            mountObserver = null;
            void init();
          }
        },
        { rootMargin: "200px" },
      );
      mountObserver.observe(host);
    } else {
      void init();
    }

    return () => {
      disposed = true;
      mountObserver?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      cleanupListeners?.();
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      geometry?.dispose();
      material?.dispose();
      renderer?.dispose();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto none auto 360px" }}
      className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={cn(
          "size-full transition-opacity duration-500 motion-reduce:transition-none",
          ready ? "opacity-100" : "opacity-0",
        )}
      />

      {showPauseControl ? (
        <button
          type="button"
          onClick={() => setPaused((prev) => !prev)}
          aria-label={paused ? "Putar animasi latar WebGL" : "Jeda animasi latar WebGL"}
          title={paused ? "Putar animasi latar" : "Jeda animasi latar"}
          className="pointer-events-auto absolute bottom-3 right-3 z-20 grid size-11 place-items-center rounded-full border border-border bg-card/85 text-muted-foreground backdrop-blur-sm transition-colors hover:border-primary/45 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {paused ? (
            <Play className="size-3.5" aria-hidden="true" />
          ) : (
            <Pause className="size-3.5" aria-hidden="true" />
          )}
        </button>
      ) : null}
    </div>
  );
}
