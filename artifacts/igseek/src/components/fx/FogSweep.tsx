/**
 * A short band of mist that drifts across the workspace whenever `trigger`
 * changes (tab switch) — the cloud-dissolve transition between scenes.
 * Pure CSS: remounting via `key` restarts the animation.
 */
export function FogSweep({ trigger }: { trigger: string }) {
  return (
    <div key={trigger} className="fx-fog-sweep" aria-hidden="true">
      <span className="fx-fog-sweep__cloud fx-fog-sweep__cloud--a" />
      <span className="fx-fog-sweep__cloud fx-fog-sweep__cloud--b" />
      <span className="fx-fog-sweep__cloud fx-fog-sweep__cloud--c" />
    </div>
  );
}

/** Slow ambient mist for hero areas. */
export function AmbientMist({ className = "" }: { className?: string }) {
  return (
    <div className={`fx-mist ${className}`} aria-hidden="true">
      <span className="fx-mist__layer fx-mist__layer--1" />
      <span className="fx-mist__layer fx-mist__layer--2" />
      <span className="fx-mist__layer fx-mist__layer--3" />
    </div>
  );
}

/**
 * Thin outline rings behind the logo, without a filled sphere.
 */
export function PortalRings({ size = 180 }: { size?: number }) {
  return (
    <div className="fx-portal" style={{ width: size, height: size }} aria-hidden="true">
      <span className="fx-portal__ring fx-portal__ring--1" />
      <span className="fx-portal__ring fx-portal__ring--2" />
      <span className="fx-portal__ring fx-portal__ring--3" />
      <span className="fx-portal__arc" />
    </div>
  );
}
