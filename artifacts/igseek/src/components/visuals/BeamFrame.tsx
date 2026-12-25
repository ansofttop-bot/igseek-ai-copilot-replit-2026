import type { ReactNode } from "react";

/**
 * A lightweight single-pass edge beam, inspired by Magic UI's BorderBeam.
 * Independently implemented with a CSS transform on one thin pseudo-element;
 * no SVG path animation, observer, or background blur is needed.
 */
export function BeamFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`igseek-beam-frame ${className}`}>
      <span className="igseek-beam-frame__beam" aria-hidden="true" />
      {children}
    </div>
  );
}
