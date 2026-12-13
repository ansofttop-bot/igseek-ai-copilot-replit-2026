import { isApkRuntime } from "@/lib/app-runtime";
import { useEffect, useRef, useState } from "react";

/**
 * Small WebGL accent for the new chat heading: an aurora rim + soft sheen in
 * the brand colour. Perf rules:
 *  - draws only while on screen (IntersectionObserver) and tab visible
 *  - DPR capped at 1 (it is a blurry glow, extra pixels buy nothing)
 *  - ~30fps cap, 2-octave value noise, no texture reads
 *  - reduced-motion / no WebGL / context loss -> static CSS gradient
 */
const VS = `attribute vec2 aPos; varying vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.0,1.0); }`;

const FS = `precision mediump float;
varying vec2 vUv;
uniform float uTime; uniform float uDark; uniform vec3 uAccent; uniform vec2 uRes;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h(i),h(i+vec2(1.0,0.0)),f.x), mix(h(i+vec2(0.0,1.0)),h(i+vec2(1.0,1.0)),f.x), f.y); }
void main(){
  vec2 p = (vUv-0.5)*vec2(uRes.x/max(uRes.y,1.0),1.0);
  float t = uTime*0.08;
  float f = n(p*2.2+vec2(t,-t)) * 0.65 + n(p*4.4-vec2(t*1.3,t)) * 0.35;
  // rim mask: strongest around the stage edge, empty in the centre
  float edge = smoothstep(0.18, 0.62, length(p*vec2(0.9,1.15)));
  float a = edge * smoothstep(0.35, 0.85, f) * mix(0.10, 0.26, uDark);
  gl_FragColor = vec4(uAccent * a, a); // premultiplied
}`;

function readAccent(): [number, number, number] {
  const root = document.documentElement;
  const raw =
    root.style.getPropertyValue("--brand") ||
    getComputedStyle(root).getPropertyValue("--brand") ||
    "";
  const v = raw.trim();
  if (v.startsWith("#") && (v.length === 7 || v.length === 4)) {
    const full = v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v;
    return [
      parseInt(full.slice(1, 3), 16) / 255,
      parseInt(full.slice(3, 5), 16) / 255,
      parseInt(full.slice(5, 7), 16) / 255,
    ];
  }
  return root.classList.contains("dark") ? [0.9, 0.14, 0.19] : [0.04, 0.04, 0.05];
}

export function HeroShaderAccent() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (fallback) return;
    if (isApkRuntime() || window.matchMedia?.("(prefers-reduced-motion: reduce), (pointer: coarse)").matches) {
      setFallback(true);
      return;
    }
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const gl = canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      powerPreference: "low-power",
    });
    if (!gl) {
      setFallback(true);
      return;
    }
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = mk(gl.VERTEX_SHADER, VS);
    const fs = mk(gl.FRAGMENT_SHADER, FS);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      setFallback(true);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uDark = gl.getUniformLocation(prog, "uDark");
    const uAccent = gl.getUniformLocation(prog, "uAccent");
    const uRes = gl.getUniformLocation(prog, "uRes");

    const resize = () => {
      const w = Math.max(1, Math.floor(wrap.clientWidth));
      const h = Math.max(1, Math.floor(wrap.clientHeight));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;
    let inView = false;
    let last = 0;
    let accent = readAccent();
    const observer = new MutationObserver(() => { accent = readAccent(); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    const start = performance.now();
    const frame = (now: number) => {
      raf = 0;
      if (!inView || document.hidden) return;
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return;
      last = now;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1f(uTime, (now - start) * 0.001);
      gl.uniform1f(uDark, document.documentElement.classList.contains("dark") ? 1 : 0);
      gl.uniform3fv(uAccent, accent);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    const kick = () => {
      if (!raf && inView && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      inView = e.isIntersecting;
      kick();
    });
    io.observe(wrap);
    document.addEventListener("visibilitychange", kick);
    const onLost = (ev: Event) => {
      ev.preventDefault();
      setFallback(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const onMotion = (ev: MediaQueryListEvent) => {
      if (ev.matches) setFallback(true);
    };
    mq?.addEventListener?.("change", onMotion);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", kick);
      canvas.removeEventListener("webglcontextlost", onLost);
      mq?.removeEventListener?.("change", onMotion);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [fallback]);

  if (fallback) return <div aria-hidden="true" className="ig-hero-accent ig-hero-accent--fallback" />;
  return (
    <div ref={wrapRef} aria-hidden="true" className="ig-hero-accent">
      <canvas ref={canvasRef} />
    </div>
  );
}
