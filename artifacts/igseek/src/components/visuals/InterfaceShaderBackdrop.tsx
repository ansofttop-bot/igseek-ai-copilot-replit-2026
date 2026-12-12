import { useEffect, useRef, useState } from "react";

type RGB = [number, number, number];

function parseColorToUnitRgb(raw: string, fallback: RGB): RGB {
  const s = (raw || "").trim();
  if (s.startsWith("#")) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (!Number.isNaN(r)) return [r / 255, g / 255, b / 255];
    } else if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r)) return [r / 255, g / 255, b / 255];
    }
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)/i);
  if (m) {
    return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  }
  return fallback;
}

function readThemeShaderState(): { isDark: boolean; accent: RGB } {
  if (typeof document === "undefined") {
    return { isDark: true, accent: [0.898, 0.141, 0.188] };
  }
  const root = document.documentElement;
  const isDark = root.classList.contains("dark");
  const computed = window.getComputedStyle(root);
  const rawBrand = root.style.getPropertyValue("--brand") || computed.getPropertyValue("--brand");
  const fallback: RGB = isDark ? [0.898, 0.141, 0.188] : [0.035, 0.035, 0.043];
  return {
    isDark,
    accent: parseColorToUnitRgb(rawBrand, fallback),
  };
}

const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/**
 * Domain-warped organic silk / aurora shader adapted strictly to:
 *  - Dark theme: pure obsidian black (#09090b) with subtle luminous accent ribbons
 *  - Light theme: pure alabaster white (#ffffff) with airy pearlescent accent caustics
 */
const FRAGMENT_SHADER = `
precision mediump float;

varying vec2 vUv;
uniform vec2 uResolution;
uniform float uTime;
uniform float uDark;
uniform vec3 uAccent;
uniform vec2 uMouse;
uniform float uEnergy; // pointer speed (0..1), drives caustic ripple

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < FBM_OCTAVES; i++) {
    v += amp * noise(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Subtle pointer parallax
  vec2 m = (uMouse - 0.5) * 0.14;
  p += m;

  float t = uTime * 0.11;

  // Two-pass domain warp for liquid silk flow
  vec2 q = vec2(
    fbm(p * 1.35 + vec2(t * 0.6, -t * 0.4)),
    fbm(p * 1.35 + vec2(-t * 0.45 + 3.1, t * 0.55 + 1.4))
  );
  vec2 r = vec2(
    fbm(p * 1.65 + 2.2 * q + vec2(1.7, 9.2) + 0.18 * t),
    fbm(p * 1.65 + 2.2 * q + vec2(8.3, 2.8) - 0.15 * t)
  );
  float f = fbm(p * 1.2 + 1.65 * r);

  // Soft directional caustic highlights
  float ribbon = smoothstep(0.32, 0.86, f);
  float sheen = smoothstep(0.45, 0.92, length(q) * 0.82);

  // Keep edges calm so header/status bars blend seamlessly
  float radialSoft = 1.0 - smoothstep(0.18, 1.15, length((uv - vec2(0.52, 0.44)) * vec2(1.05, 1.15)));
  float topCornerGlow = exp(-length((uv - vec2(0.82, 0.88)) * vec2(1.5, 1.8)) * 2.4);
  float bottomCornerGlow = exp(-length((uv - vec2(0.16, 0.16)) * vec2(1.6, 1.9)) * 2.5);
  float field = clamp(radialSoft * 0.55 + topCornerGlow * 0.48 + bottomCornerGlow * 0.42, 0.0, 1.0);

  // Dark theme base: pure obsidian #09090b
  vec3 darkBase = vec3(0.0353, 0.0353, 0.0431);
  vec3 darkAccentDeep = mix(darkBase, uAccent, 0.20);
  vec3 darkAccentGlow = mix(darkBase, uAccent, 0.34);
  vec3 darkColor = darkBase;
  darkColor = mix(darkColor, darkAccentDeep, ribbon * field * 0.72);
  darkColor = mix(darkColor, darkAccentGlow, sheen * topCornerGlow * 0.45);
  // Subtle cool-silver micro-sheen on silk crests
  darkColor += vec3(0.025, 0.026, 0.032) * pow(ribbon, 2.4) * field;

  // Light theme base: pure alabaster #ffffff
  vec3 lightBase = vec3(1.0, 1.0, 1.0);
  vec3 lightAccentSoft = mix(lightBase, uAccent, 0.11);
  vec3 lightAccentMist = mix(lightBase, uAccent, 0.17);
  vec3 lightColor = lightBase;
  lightColor = mix(lightColor, lightAccentSoft, ribbon * field * 0.78);
  lightColor = mix(lightColor, lightAccentMist, sheen * bottomCornerGlow * 0.48);
  // Delicate pearl-cool contrast on silk folds
  lightColor = mix(lightColor, vec3(0.955, 0.958, 0.972), (1.0 - ribbon) * field * 0.22);

  vec3 col = mix(lightColor, darkColor, uDark);

  // Pointer caustic ripple: soft ring that follows the cursor, scaled by speed.
  vec2 pm = (uMouse - 0.5) * vec2(aspect, 1.0);
  float d = length((uv - 0.5) * vec2(aspect, 1.0) - pm);
  float ring = sin(d * 38.0 - uTime * 2.4) * exp(-d * 5.5);
  col += (uDark * 0.5 + 0.2) * uAccent * ring * ring * 0.10 * uEnergy;

  // Architectural micro-grid (screen-space, ~1px hairlines every 64px)
  vec2 g = abs(fract(gl_FragCoord.xy / 64.0) - 0.5);
  float line = 1.0 - smoothstep(0.0, 0.012, min(g.x, g.y) - 0.488);
  col += mix(-0.010, 0.010, uDark) * line * field;

  // Ultra-fine dithering to prevent 8-bit gradient banding
  float dither = (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * (1.2 / 255.0);
  col = clamp(col + dither, 0.0, 1.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function InterfaceShaderBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [useFallback, setUseFallback] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches || window.matchMedia?.("(pointer: coarse)")?.matches || window.innerWidth < 768) {
      setUseFallback(true);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl =
      (canvas.getContext("webgl", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
        preserveDrawingBuffer: false,
      }) as WebGLRenderingContext | null) ||
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);

    if (!gl) {
      setUseFallback(true);
      return;
    }

    // Perf budget: coarse pointers / narrow screens get a 3-octave FBM, a lower
    // DPR cap and a ~30fps frame cap. Desktop keeps 4 octaves at full rate.
    const isCoarse = window.matchMedia?.("(pointer: coarse)").matches || window.innerWidth < 768;
    const minFrameMs = isCoarse ? 33 : 0;
    const octaves = isCoarse ? 3 : 4;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, `#define FBM_OCTAVES ${octaves}\n${FRAGMENT_SHADER}`);
    if (!vs || !fs) {
      setUseFallback(true);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setUseFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setUseFallback(true);
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    );

    const aPos = gl.getAttribLocation(program, "aPos");
    const uResolution = gl.getUniformLocation(program, "uResolution");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uDark = gl.getUniformLocation(program, "uDark");
    const uAccent = gl.getUniformLocation(program, "uAccent");
    const uMouse = gl.getUniformLocation(program, "uMouse");
    const uEnergy = gl.getUniformLocation(program, "uEnergy");

    const initial = readThemeShaderState();
    let targetDark = initial.isDark ? 1 : 0;
    let currentDark = targetDark;
    let targetAccent: RGB = [...initial.accent];
    let currentAccent: RGB = [...initial.accent];
    let targetMouse: [number, number] = [0.5, 0.5];
    let currentMouse: [number, number] = [0.5, 0.5];
    let energy = 0;
    let lastFrame = 0;

    const syncThemeTarget = () => {
      const next = readThemeShaderState();
      targetDark = next.isDark ? 1 : 0;
      targetAccent = next.accent;
    };

    const observer = new MutationObserver(syncThemeTarget);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    window.addEventListener("igseek:theme-change", syncThemeTarget);
    window.addEventListener("igseek:accent-change", syncThemeTarget);

    const onPointerMove = (e: PointerEvent) => {
      targetMouse = [
        e.clientX / Math.max(window.innerWidth, 1),
        1 - e.clientY / Math.max(window.innerHeight, 1),
      ];
    };
    if (!isCoarse) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
    }

    const resize = () => {
      const dprCap = isCoarse ? 0.95 : 1.35;
      const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    resize();
    window.addEventListener("resize", resize, { passive: true });

    let rafId = 0;
    let running = !document.hidden;
    const startTs = performance.now();

    const render = (now: number) => {
      if (!running) return;
      if (minFrameMs && now - lastFrame < minFrameMs) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      lastFrame = now;
      const elapsed = (now - startTs) * 0.001;

      // Smoothly interpolate theme, accent, and pointer
      currentDark += (targetDark - currentDark) * 0.08;
      currentAccent[0] += (targetAccent[0] - currentAccent[0]) * 0.08;
      currentAccent[1] += (targetAccent[1] - currentAccent[1]) * 0.08;
      currentAccent[2] += (targetAccent[2] - currentAccent[2]) * 0.08;
      const dx = targetMouse[0] - currentMouse[0];
      const dy = targetMouse[1] - currentMouse[1];
      currentMouse[0] += dx * 0.05;
      currentMouse[1] += dy * 0.05;
      energy += (Math.min(1, Math.hypot(dx, dy) * 18) - energy) * 0.08;

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.uniform2f(uResolution, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uDark, currentDark);
      gl.uniform3f(uAccent, currentAccent[0], currentAccent[1], currentAccent[2]);
      gl.uniform2f(uMouse, currentMouse[0], currentMouse[1]);
      gl.uniform1f(uEnergy, energy);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      rafId = window.requestAnimationFrame(render);
    };

    const onVisibilityChange = () => {
      running = !document.hidden;
      if (running) {
        rafId = window.requestAnimationFrame(render);
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    // GPU context loss: stop drawing; fall back to the CSS gradient. A restored
    // context needs fresh GL objects, so we simply keep the static fallback.
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = 0;
      setUseFallback(true);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    const onReducedMotionChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) { running = false; if (rafId) window.cancelAnimationFrame(rafId); rafId = 0; setUseFallback(true); }
    };
    mq?.addEventListener?.("change", onReducedMotionChange);

    if (running) {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      running = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener("igseek:theme-change", syncThemeTarget);
      window.removeEventListener("igseek:accent-change", syncThemeTarget);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      mq?.removeEventListener?.("change", onReducedMotionChange);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  if (useFallback) {
    return <div aria-hidden="true" className="igseek-live-shader igseek-live-shader--fallback" />;
  }

  return <canvas ref={canvasRef} aria-hidden="true" className="igseek-live-shader" />;
}
