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

// Keep the central reading column clear as the contours drift.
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

void main() {
  vec2 uv = vUv;
  float t = uTime * 0.18;
  float x = uv.x + (uMouse.x - 0.5) * 0.025;
  float side = smoothstep(0.13, 0.56, abs(x - 0.5));
  float wave = 0.52 + 0.19 * cos(5.2 * x + 0.35 * sin(t))
                    + 0.07 * sin(10.0 * x - t) + 0.02 * (uMouse.y - 0.5);
  float y = uv.y - wave;
  float spread = 0.15 + 0.06 * cos(8.0 * x + t);
  float band = y / spread;
  float glow = exp(-abs(band) * 0.85);
  float folds = 0.5 + 0.5 * cos(28.0 * band + 1.4 * sin(9.0 * x + t));
  float ink = glow * (0.54 + 0.46 * pow(folds, 6.0));
  float distanceToPointer = length((uv - uMouse) * vec2(uResolution.x / uResolution.y, 1.0));
  float highlight = uEnergy * exp(-6.0 * distanceToPointer);
  vec3 base = mix(vec3(0.994, 0.994, 1.0), vec3(0.025, 0.025, 0.036), uDark);
  vec3 col = mix(base, uAccent, side * (ink + highlight * 0.25) * mix(0.24, 0.56, uDark));
  col += (hash(gl_FragCoord.xy / 256.0) - 0.5) * 0.012;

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
    if (useFallback || typeof window === "undefined") return;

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

    const minFrameMs = 33;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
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
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1);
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
      if (now - lastFrame < minFrameMs) {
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
  }, [useFallback]);

  if (useFallback) {
    return <div aria-hidden="true" className="igseek-live-shader igseek-live-shader--fallback" />;
  }

  return <canvas ref={canvasRef} aria-hidden="true" className="igseek-live-shader" />;
}
