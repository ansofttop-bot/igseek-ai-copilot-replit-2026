import { useEffect, useMemo, useState } from 'react';
import { ShaderGradient, ShaderGradientCanvas } from '@shadergradient/react';

type RGB = [number, number, number];

interface BackdropPalette {
  color1: string;
  color2: string;
  color3: string;
  brightness: number;
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const SKY_TINT: RGB = [214, 234, 252];
const NEUTRAL: RGB = [128, 130, 138];

function parseColor(raw: string): RGB | null {
  const value = raw.trim();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (!Number.isNaN(r)) return [r, g, b];
    } else if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r)) return [r, g, b];
    }
  }
  const m = value.match(/rgba?(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function mix(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function toHex(c: RGB): string {
  const channel = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(c[0])}${channel(c[1])}${channel(c[2])}`;
}

/**
 * Derives the three ShaderGradient colors from the live theme tokens
 * (--brand + .dark), so every accent preset (red / emerald / blue / ...) keeps
 * working. Stage 4: the accent is pulled toward a neutral gray before use —
 * a saturated brand color (the default red) used to paint bright red patches
 * and blown 3d-light hotspots on the dark theme. The dark palette now holds
 * no bright color at all, so the glow stays barely visible, desaturated and
 * even; the CSS layer on top adds the final tone-down.
 */
function readPalette(): BackdropPalette {
  if (typeof document === 'undefined') {
    return { color1: '#dce4fb', color2: '#f2dcf5', color3: '#d6eafc', brightness: 1.2 };
  }

  const doc = document.documentElement;
  const isDark = doc.classList.contains('dark');
  const style = getComputedStyle(doc);
  const brand = parseColor(style.getPropertyValue('--brand')) ??
    (isDark ? ([239, 68, 68] as RGB) : ([24, 24, 27] as RGB));

  const spread = Math.max(brand[0], brand[1], brand[2]) - Math.min(brand[0], brand[1], brand[2]);
  const accent: RGB = spread < 8 ? (isDark ? [70, 82, 150] : [58, 76, 150]) : brand;
  const muted: RGB = mix(accent, NEUTRAL, isDark ? 0.55 : 0.3);

  if (isDark) {
    return {
      color1: toHex(mix(muted, BLACK, 0.86)),
      color2: toHex(mix(muted, BLACK, 0.66)),
      color3: toHex(mix(muted, BLACK, 0.4)),
      brightness: 0.85,
    };
  }

  return {
    color1: toHex(mix(muted, WHITE, 0.86)),
    color2: toHex(mix(muted, WHITE, 0.64)),
    color3: toHex(mix(mix(muted, WHITE, 0.5), SKY_TINT, 0.5)),
    brightness: 1.24,
  };
}

function isCompactViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768;
}

/**
 * The real @shadergradient/react scene. Loaded through React.lazy so three.js,
 * @react-three/fiber and @shadergradient/react stay out of the critical path
 * (the CSS gradient fallback covers the suspense window).
 *
 * Peer stack: @react-three/fiber@9 (React 19 renderer) + three + three-stdlib +
 * camera-controls, exactly as documented by ruucm/shadergradient for
 * non-Next.js Vite apps.
 */
export default function ShaderGradientScene() {
  const [palette, setPalette] = useState<BackdropPalette>(() => readPalette());
  const [pointer, setPointer] = useState({ x: 0.5, y: 0.5 });

  const compact = useMemo(() => isCompactViewport(), []);
  const pixelDensity = useMemo(() => {
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    return compact ? Math.min(dpr, 1.25) : Math.min(dpr, 1.5);
  }, [compact]);

  // Theme / accent changes arrive as class or inline-style mutations on <html>.
  useEffect(() => {
    const observer = new MutationObserver(() => setPalette(readPalette()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
    return () => observer.disconnect();
  }, []);

  // Subtle camera parallax, throttled: ShaderGradient applies camera props via
  // camera-controls with damping, so ~7 updates/s are plenty for a smooth drift.
  useEffect(() => {
    if (compact) return;
    let last = 0;
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - last < 140) return;
      last = now;
      const x = e.clientX / Math.max(window.innerWidth, 1);
      const y = e.clientY / Math.max(window.innerHeight, 1);
      setPointer((prev) =>
        Math.abs(prev.x - x) < 0.004 && Math.abs(prev.y - y) < 0.004 ? prev : { x, y },
      );
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [compact]);

  const cAzimuthAngle = 180 + (0.5 - pointer.x) * 10;
  const cPolarAngle = 90 + (0.5 - pointer.y) * 8;

  return (
    <ShaderGradientCanvas
      className="igseek-shader-backdrop"
      style={{ position: 'fixed', inset: 0 }}
      pointerEvents="none"
      pixelDensity={pixelDensity}
      fov={45}
      powerPreference="low-power"
      lazyLoad
      threshold={0}
      rootMargin="0px"
    >
      <ShaderGradient
        control="props"
        type="plane"
        animate="on"
        shader="defaults"
        uSpeed={compact ? 0.2 : 0.26}
        uStrength={compact ? 1.7 : 2.0}
        uDensity={1.1}
        uFrequency={5.5}
        lightType="3d"
        brightness={palette.brightness}
        grain={compact ? 'off' : 'on'}
        grainBlending={1.25}
        color1={palette.color1}
        color2={palette.color2}
        color3={palette.color3}
        cDistance={3.6}
        cAzimuthAngle={cAzimuthAngle}
        cPolarAngle={cPolarAngle}
        cameraZoom={1}
        rotationX={0}
        rotationY={10}
        rotationZ={50}
        positionX={-1.4}
        positionY={0}
        positionZ={0}
        wireframe={false}
        zoomOut={false}
        toggleAxis={false}
        enableTransition
      />
    </ShaderGradientCanvas>
  );
}
