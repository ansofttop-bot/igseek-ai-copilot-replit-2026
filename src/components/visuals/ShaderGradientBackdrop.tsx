import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react';

/**
 * IGseek backdrop: @shadergradient/react on @react-three/fiber.
 *
 * The heavy peer stack (three, fiber 9, three-stdlib, camera-controls) is
 * behind React.lazy so it never blocks first paint. Mounting rules:
 *  - prefers-reduced-motion  -> static CSS gradient fallback (no WebGL loop)
 *  - no WebGL2               -> static CSS gradient fallback
 *  - runtime scene error     -> error boundary swaps in the CSS fallback
 *
 * The CSS fallback itself is the stage-1 gradient from
 * src/liquid-enhancements.css (.igseek-shader-fallback).
 */
const ShaderGradientScene = lazy(() => import('./ShaderGradientScene'));

function FallbackLayer() {
  return <div aria-hidden="true" className="igseek-shader-backdrop igseek-shader-fallback" />;
}

class SceneErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn('[ShaderGradientBackdrop] scene failed, using CSS fallback:', error);
  }

  render() {
    return this.state.failed ? <FallbackLayer /> : this.props.children;
  }
}

function webgl2Supported(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!canvas.getContext('webgl2');
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function ShaderGradientBackdrop() {
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const [webgl, setWebgl] = useState(true);

  useEffect(() => {
    setWebgl(webgl2Supported());
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(!!mq?.matches);
    mq?.addEventListener?.('change', onChange);
    return () => mq?.removeEventListener?.('change', onChange);
  }, []);

  if (reducedMotion || !webgl) {
    return <FallbackLayer />;
  }

  return (
    <SceneErrorBoundary>
      <Suspense fallback={<FallbackLayer />}>
        <ShaderGradientScene />
      </Suspense>
    </SceneErrorBoundary>
  );
}
