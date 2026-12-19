import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "@/components/icons/lucide-compat";

import { cn } from "@/lib/utils";

export type Auth3dMode = "masuk" | "daftar" | "lupa" | "admin" | "mfa";
export type AuthFocusField = "idle" | "name" | "email" | "password";

const MODE_PALETTE: Record<
  Auth3dMode,
  {
    base: string;
    deep: string;
    ribbon: string;
    highlight: string;
    warm: string;
  }
> = {
  masuk: {
    base: "#031a1d",
    deep: "#073c42",
    ribbon: "#158087",
    highlight: "#57d2d6",
    warm: "#e5b860",
  },
  daftar: {
    base: "#042023",
    deep: "#0b4d52",
    ribbon: "#1d9699",
    highlight: "#7fe5e0",
    warm: "#f2ca78",
  },
  lupa: {
    base: "#051921",
    deep: "#0d3e4e",
    ribbon: "#1b748a",
    highlight: "#7ad1e6",
    warm: "#c7dce0",
  },
  admin: {
    base: "#031518",
    deep: "#063238",
    ribbon: "#116c73",
    highlight: "#4fc4c8",
    warm: "#d8b46a",
  },
  mfa: {
    base: "#04161e",
    deep: "#0a3644",
    ribbon: "#16687c",
    highlight: "#6bc6da",
    warm: "#bfd6dc",
  },
};

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

/**
 * Custom GLSL Three.js WebGL Fluid Silk & Luminous Light-Ribbon Shader
 * (bergaya Stripe / Raycast, tanpa bentuk kubus, cincin, atau poligon mentah).
 * - Multi-octave simplex noise & domain warping untuk lipatan pita cahaya 3D organik.
 * - Dithering film-grain ultra halus untuk menghilangkan color banding di monitor modern.
 * - Bereaksi mulus terhadap posisi kursor (uMouse), mode (masuk / daftar / lupa),
 *   dan fokus kata sandi (uCalm meredam laju arus fluida secara tenang).
 */
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uMouse;
  uniform float uCalm;
  uniform vec3 uBase;
  uniform vec3 uDeep;
  uniform vec3 uRibbon;
  uniform vec3 uHighlight;
  uniform vec3 uWarm;

  varying vec2 vUv;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(
      0.211324865405187,
      0.366025403784439,
      -0.577350269189626,
      0.024390243902439
    );
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(i);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amp = 0.52;
    mat2 rot = mat2(0.82, 0.57, -0.57, 0.82);
    for (int i = 0; i < 4; i++) {
      value += amp * snoise(p);
      p = rot * p * 1.92;
      amp *= 0.5;
    }
    return value;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 uv = vUv;
    vec2 aspect = vec2(uResolution.x / max(1.0, uResolution.y), 1.0);
    vec2 p = (uv - 0.5) * aspect;
    vec2 mouseVec = (uMouse - 0.5) * aspect;

    float t = uTime * 0.16;

    // Lapisan warp fluida organik 3D (tanpa batas kotak atau poligon)
    vec2 q = vec2(
      fbm(p * 1.15 + vec2(t * 0.65, -t * 0.42) + mouseVec * 0.22),
      fbm(p * 1.15 + vec2(-t * 0.52, t * 0.48) + vec2(4.2, 1.9))
    );

    vec2 r = vec2(
      fbm(p * 1.35 + 1.45 * q + vec2(1.7, 9.2) + t * 0.32),
      fbm(p * 1.35 + 1.45 * q + vec2(8.3, 2.8) - t * 0.28)
    );

    float flow = fbm(p * 1.25 + 1.3 * r);

    // Tiga pita cahaya sutra berlapis dengan sudut diagonal halus
    float band1 = exp(-pow((p.y * 1.65 - p.x * 0.58 + q.x * 0.95 + sin(t * 1.2) * 0.12) * 2.1, 2.0));
    float band2 = exp(-pow((p.y * 1.35 + p.x * 0.45 - r.y * 0.85 - 0.18) * 2.6, 2.0));
    float band3 = exp(-pow((p.y * 2.1 - p.x * 0.82 + r.x * 0.72 + 0.34) * 3.1, 2.0));

    // Sorotan spekular halus mengikuti posisi kursor
    float cursorGlow = exp(-length(p - mouseVec * 0.72) * 2.1) * (1.0 - uCalm * 0.45);

    // Komposisi warna ink-teal & aksen warm champagne Ebrystore
    vec3 col = mix(uBase, uDeep, smoothstep(-0.55, 0.65, flow + p.y * 0.35));
    col = mix(col, uRibbon, clamp(band1 * 0.72 + smoothstep(0.12, 0.75, r.x) * 0.28, 0.0, 1.0));
    col += uHighlight * (band2 * 0.44 + band3 * 0.26 + cursorGlow * 0.24);
    col += uWarm * (pow(band1 * max(0.0, 0.55 + flow), 1.45) * 0.52 + band3 * 0.16);

    // Vignette lembut agar fokus visual terjaga dan teks bawah selalu kontras tinggi
    float vig = smoothstep(1.38, 0.28, length(p * vec2(0.9, 1.05)));
    col *= 0.74 + 0.26 * vig;

    // Anti-banding film grain mikro
    float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * 0.018;
    col = clamp(col + grain, 0.0, 1.0);

    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Kanvas WebGL Three.js penuh berbasis shader fluida & pita cahaya sutra 3D.
 * - Tanpa kubus, cincin, atau poligon mentah.
 * - Bereaksi mulus terhadap mode (masuk / daftar / lupa), fokus sandi, dan kursor.
 * - Aman SSR (Three.js dimuat malas di browser), mendukung jeda WCAG 2.2.2 dan
 *   otomatis berhenti pada prefers-reduced-motion atau saat tab tersembunyi.
 */
export function EbryAuth3d({
  mode,
  focusField = "idle",
  className,
}: {
  mode: Auth3dMode;
  focusField?: AuthFocusField;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);

  const modeRef = useRef<Auth3dMode>(mode);
  modeRef.current = mode;

  const focusRef = useRef<AuthFocusField>(focusField);
  focusRef.current = focusField;

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const visibleRef = useRef(true);
  const mouseRef = useRef({ tx: 0.56, ty: 0.48, cx: 0.56, cy: 0.48 });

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

    let disposed = false;
    let rafId = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let geometry: import("three").PlaneGeometry | null = null;
    let material: import("three").ShaderMaterial | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let intersectionObserver: IntersectionObserver | null = null;
    let cleanupListeners: (() => void) | null = null;

    async function mount() {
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
          alpha: false,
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
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      const initial = MODE_PALETTE[modeRef.current] ?? MODE_PALETTE.masuk;
      const cBase = new THREE.Color(initial.base);
      const cDeep = new THREE.Color(initial.deep);
      const cRibbon = new THREE.Color(initial.ribbon);
      const cHigh = new THREE.Color(initial.highlight);
      const cWarm = new THREE.Color(initial.warm);

      const tBase = new THREE.Color(initial.base);
      const tDeep = new THREE.Color(initial.deep);
      const tRibbon = new THREE.Color(initial.ribbon);
      const tHigh = new THREE.Color(initial.highlight);
      const tWarm = new THREE.Color(initial.warm);

      const resolution = new THREE.Vector2(1, 1);
      const mouse = new THREE.Vector2(0.56, 0.48);

      geometry = new THREE.PlaneGeometry(2, 2);
      material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uResolution: { value: resolution },
          uMouse: { value: mouse },
          uCalm: { value: 0 },
          uBase: { value: cBase },
          uDeep: { value: cDeep },
          uRibbon: { value: cRibbon },
          uHighlight: { value: cHigh },
          uWarm: { value: cWarm },
        },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        depthWrite: false,
      });

      const quad = new THREE.Mesh(geometry, material);
      scene.add(quad);

      function syncSize() {
        const el = hostRef.current;
        if (!el || !renderer) return;
        const rect = el.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        resolution.set(w, h);
        renderer.setSize(w, h, false);
      }

      syncSize();

      let elapsed = 4.2;
      let calmCurrent = 0;
      let lastNow = performance.now();

      function renderFrame(dt: number, advance: boolean) {
        if (!material) return;
        const calmTarget = focusRef.current === "password" ? 1 : 0;
        calmCurrent = THREE.MathUtils.lerp(calmCurrent, calmTarget, advance ? 0.06 : 0.4);

        if (advance) {
          const speed = 1 - calmCurrent * 0.62;
          elapsed += dt * speed;
        }

        const pal = MODE_PALETTE[modeRef.current] ?? MODE_PALETTE.masuk;
        tBase.set(pal.base);
        tDeep.set(pal.deep);
        tRibbon.set(pal.ribbon);
        tHigh.set(pal.highlight);
        tWarm.set(pal.warm);

        const colorRate = advance ? 0.055 : 0.35;
        cBase.lerp(tBase, colorRate);
        cDeep.lerp(tDeep, colorRate);
        cRibbon.lerp(tRibbon, colorRate);
        cHigh.lerp(tHigh, colorRate);
        cWarm.lerp(tWarm, colorRate);

        const m = mouseRef.current;
        m.cx = THREE.MathUtils.lerp(m.cx, m.tx, 0.055);
        m.cy = THREE.MathUtils.lerp(m.cy, m.ty, 0.055);
        mouse.set(m.cx, m.cy);

        material.uniforms.uTime.value = elapsed;
        material.uniforms.uCalm.value = calmCurrent;
        activeRenderer.render(scene, camera);
      }

      // Render frame perdana segera sehingga visual langsung hidup bahkan saat reduced-motion.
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
        mouseRef.current.tx = Math.max(0.05, Math.min(0.95, nx));
        mouseRef.current.ty = Math.max(0.05, Math.min(0.95, ny));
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

      if (typeof IntersectionObserver !== "undefined") {
        intersectionObserver = new IntersectionObserver(
          (entries) => {
            visibleRef.current = entries.some((entry) => entry.isIntersecting);
            if (visibleRef.current) lastNow = performance.now();
          },
          { threshold: 0.02 },
        );
        intersectionObserver.observe(container);
      }

      cleanupListeners = () => {
        targetCanvas.removeEventListener("webglcontextlost", onContextLost);
        document.removeEventListener("visibilitychange", onVisibility);
        if (finePointer) {
          window.removeEventListener("pointermove", onPointerMove);
        }
      };
    }

    void mount();

    return () => {
      disposed = true;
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
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden bg-hero-gradient",
        className,
      )}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={cn(
          "size-full transition-opacity duration-500 motion-reduce:transition-none",
          ready ? "opacity-100" : "opacity-0",
        )}
      />

      <button
        type="button"
        onClick={() => setPaused((prev) => !prev)}
        aria-label={paused ? "Putar animasi 3D" : "Jeda animasi 3D"}
        title={paused ? "Putar animasi latar" : "Jeda animasi latar"}
        className="pointer-events-auto absolute bottom-6 right-6 z-20 grid size-11 place-items-center rounded-full border border-white/20 bg-[#031a1d]/65 text-[#faf8f3]/85 backdrop-blur-sm transition-colors hover:bg-[#063238] hover:text-[#faf8f3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#faf8f3]"
      >
        {paused ? (
          <Play className="size-3.5" aria-hidden="true" />
        ) : (
          <Pause className="size-3.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
