import type { SVGProps } from "react";

export type IgseekIconProps = SVGProps<SVGSVGElement> & {
  size?: number | string;
  active?: boolean;
};

function baseProps(props: IgseekIconProps) {
  const { size, active: _active, width, height, ...rest } = props;
  return {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.85,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    ...(size !== undefined ? { width: size, height: size } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...rest,
  };
}

/** Studio condenser microphone with acoustic grille & subtle sound arc */
export function IconStudioMic(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="8.5" y="3" width="7" height="11" rx="3.5" fill="currentColor" fillOpacity="0.14" />
      <path d="M10.5 6.5h3M10.5 9.2h3" strokeWidth="1.45" opacity="0.72" />
      <path d="M5.5 11.2a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.7V21M9 21h6" />
      <path d="M19.2 6.8a3.6 3.6 0 0 1 0 4.4" strokeWidth="1.5" opacity="0.6" />
    </svg>
  );
}

/** Active recording / muted studio microphone with diagonal cut */
export function IconStudioMicOff(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="8.5" y="3" width="7" height="11" rx="3.5" fill="currentColor" fillOpacity="0.18" />
      <path d="M5.5 11.2a6.5 6.5 0 0 0 10.6 5" />
      <path d="M18.5 11.2a6.4 6.4 0 0 1-.4 2.2" />
      <path d="M12 17.7V21M9 21h6" />
      <path d="M4 4l16 16" strokeWidth="2" />
    </svg>
  );
}

/** Asymmetric 5-bar Wave audio spectrum */
export function IconWavePulse(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M3.5 10.5v3" strokeWidth="2.1" />
      <path d="M7.75 7v10" strokeWidth="2.1" />
      <path d="M12 4v16" strokeWidth="2.2" />
      <path d="M16.25 7.8v8.4" strokeWidth="2.1" />
      <path d="M20.5 10.5v3" strokeWidth="2.1" />
    </svg>
  );
}

/** Signature Home icon with soft arch roof and hearth dot */
export function IconHomePrism(props: IgseekIconProps) {
  const active = Boolean(props.active || (props.fill && props.fill !== "none"));
  return (
    <svg {...baseProps(props)}>
      <path
        d="M4 10.6 11.2 4.3a1.25 1.25 0 0 1 1.6 0L20 10.6v7.9A2.5 2.5 0 0 1 17.5 21h-11A2.5 2.5 0 0 1 4 18.5v-7.9Z"
        fill="currentColor"
        fillOpacity={active ? "0.22" : "0.09"}
      />
      <path d="M9.5 21v-5.2a2.5 2.5 0 0 1 5 0V21" />
      <circle cx="12" cy="10.2" r="1.25" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Signature IGseek Assistant emblem — stylized fox-eared AI core with spark */
export function IconAssistantCore(props: IgseekIconProps) {
  const active = Boolean(props.active);
  return (
    <svg {...baseProps(props)}>
      <path
        d="M5.2 9.8 6.4 4.3l4.2 2.7a6.6 6.6 0 0 1 2.8 0l4.2-2.7 1.2 5.5A7.2 7.2 0 0 1 12 20.5a7.2 7.2 0 0 1-6.8-10.7Z"
        fill="currentColor"
        fillOpacity={active ? "0.22" : "0.11"}
      />
      <circle cx="9.4" cy="12.4" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="12.4" r="1.15" fill="currentColor" stroke="none" />
      <path d="M10.4 15.8c.9.7 2.3.7 3.2 0" strokeWidth="1.6" />
    </svg>
  );
}

/** Distinctive 4-cell Bento Grid with tilted diamond spark in top-right */
export function IconMoreBento(props: IgseekIconProps) {
  const active = Boolean(props.active);
  return (
    <svg {...baseProps(props)}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2.4" fill="currentColor" fillOpacity={active ? "0.28" : "0.12"} />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2.4" fill="currentColor" fillOpacity={active ? "0.28" : "0.12"} />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2.4" fill="currentColor" fillOpacity={active ? "0.28" : "0.12"} />
      <path
        d="M17 3.4 20.6 7 17 10.6 13.4 7 17 3.4Z"
        fill="currentColor"
        fillOpacity={active ? "0.45" : "0.2"}
      />
    </svg>
  );
}

/** Soft orbital plus for composer attachment button */
export function IconAttachPlus(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.08" strokeOpacity="0.35" strokeWidth="1.4" />
      <path d="M12 7.8v8.4M7.8 12h8.4" strokeWidth="2.1" />
    </svg>
  );
}

/** Crisp upward impulse arrow for Send */
export function IconSendImpulse(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M12 18.5V5.8" strokeWidth="2.2" />
      <path d="M6.8 10.8 12 5.5l5.2 5.3" strokeWidth="2.2" />
    </svg>
  );
}

/** Elegant asymmetric sidebar menu trigger */
export function IconMenuTrigger(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M4 7.5h16" strokeWidth="2" />
      <path d="M4 12.5h11.5" strokeWidth="2" />
      <path d="M4 17.5h7.5" strokeWidth="2" opacity="0.72" />
    </svg>
  );
}

/** Signature New Chat pen with spark */
export function IconNewChatSpark(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M12 4.5H7.2A2.7 2.7 0 0 0 4.5 7.2v9.6a2.7 2.7 0 0 0 2.7 2.7h9.6a2.7 2.7 0 0 0 2.7-2.7V12"
        strokeWidth="1.8"
      />
      <path
        d="M16.4 4.2a1.85 1.85 0 0 1 2.6 2.6l-6.6 6.6-3.3.7.7-3.3 6.6-6.6Z"
        fill="currentColor"
        fillOpacity="0.18"
      />
    </svg>
  );
}

/** Distinctive search lens with subtle reflection */
export function IconSearchLens(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="10.8" cy="10.8" r="6.8" fill="currentColor" fillOpacity="0.09" />
      <path d="M8.4 8.2a3.4 3.4 0 0 1 3.6-.6" strokeWidth="1.45" opacity="0.65" />
      <path d="M16 16l4.2 4.2" strokeWidth="2.1" />
    </svg>
  );
}

/** Library: layered volumes with luminous bookmark */
export function IconLibraryTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="4" y="4.5" width="4.5" height="15" rx="1.4" fill="currentColor" fillOpacity="0.14" />
      <rect x="10.2" y="6.5" width="4.5" height="13" rx="1.4" fill="currentColor" fillOpacity="0.08" />
      <path d="M16.7 5.6 20.4 18.8" strokeWidth="2.1" />
      <circle cx="6.25" cy="8.2" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Projects: sculpted folder with inner badge */
export function IconProjectsTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M3.5 7.2A2.2 2.2 0 0 1 5.7 5h3.9l2 2.2h6.7a2.2 2.2 0 0 1 2.2 2.2v7.9a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V7.2Z"
        fill="currentColor"
        fillOpacity="0.13"
      />
      <path d="M8 13.4h8" strokeWidth="1.6" opacity="0.65" />
    </svg>
  );
}

/** Video Studio: cinema lens frame with play prism */
export function IconVideoTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="3.2" fill="currentColor" fillOpacity="0.12" />
      <path d="M10.2 9.4 15.2 12l-5 2.6V9.4Z" fill="currentColor" fillOpacity="0.35" />
      <circle cx="7" cy="8.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Saved: ribbon bookmark with center diamond */
export function IconSavedTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M6.2 4.5h11.6a1.5 1.5 0 0 1 1.5 1.5v14.2l-7.3-4.3-7.3 4.3V6a1.5 1.5 0 0 1 1.5-1.5Z"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <path d="M12 8.2 13.4 9.8 12 11.4 10.6 9.8 12 8.2Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Engine: code chevrons with lightning core */
export function IconEngineTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="3" y="4.5" width="18" height="15" rx="3.4" fill="currentColor" fillOpacity="0.1" />
      <path d="M8.8 9.2 6.2 12l2.6 2.8" />
      <path d="M15.2 9.2 17.8 12l-2.6 2.8" />
      <path d="M13 8.4 11 15.6" strokeWidth="1.7" />
    </svg>
  );
}

/** Flow: connected autonomous workflow nodes */
export function IconFlowTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="3.5" y="4" width="6.2" height="6.2" rx="2" fill="currentColor" fillOpacity="0.18" />
      <rect x="14.3" y="4" width="6.2" height="6.2" rx="2" fill="currentColor" fillOpacity="0.1" />
      <rect x="8.9" y="13.8" width="6.2" height="6.2" rx="2" fill="currentColor" fillOpacity="0.16" />
      <path d="M9.7 7.1h4.6M6.6 10.2v1.6a2 2 0 0 0 2 2h.3M17.4 10.2v1.6a2 2 0 0 1-2 2h-.3" strokeWidth="1.65" />
    </svg>
  );
}

/** Skills: geometric modular crystal */
export function IconSkillsTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6L12 3.2Z"
        fill="currentColor"
        fillOpacity="0.13"
      />
      <path d="M12 12 19.6 7.6M12 12 4.4 7.6M12 12v8.8" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Memory: neural ring with twin memory nodes */
export function IconMemoryTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="7.8" fill="currentColor" fillOpacity="0.1" />
      <path d="M8.5 10.2h7M8.5 13.8h4.8" strokeWidth="1.75" />
      <circle cx="15.8" cy="13.8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="17.8" cy="6.2" r="1.7" fill="currentColor" fillOpacity="0.3" />
    </svg>
  );
}

/** Local: on-device chip with download pulse */
export function IconLocalTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="4.5" y="4.5" width="15" height="15" rx="3.4" fill="currentColor" fillOpacity="0.12" />
      <path d="M12 8v6.2M9.4 11.8 12 14.4l2.6-2.6" strokeWidth="1.85" />
      <path d="M8.5 16.6h7" strokeWidth="1.6" opacity="0.7" />
    </svg>
  );
}

/** Docs: crafted page with folded corner & code lines */
export function IconDocsTile(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M6.5 3.8h7.2l4.8 4.8v11.6a1.8 1.8 0 0 1-1.8 1.8H6.5a1.8 1.8 0 0 1-1.8-1.8V5.6a1.8 1.8 0 0 1 1.8-1.8Z"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <path d="M13.5 3.8v4.9h4.9" strokeWidth="1.65" />
      <path d="M8.4 12.6h7.2M8.4 16h4.8" strokeWidth="1.7" opacity="0.78" />
    </svg>
  );
}

/** Settings: precision dial ring with twin accents */
export function IconSettingsDial(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="7.8" fill="currentColor" fillOpacity="0.09" strokeDasharray="3.6 2.5" />
      <circle cx="12" cy="12" r="3.4" fill="currentColor" fillOpacity="0.2" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Camera lens for attach menu */
export function IconCameraLens(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M4.2 8.5A2.2 2.2 0 0 1 6.4 6.3h2.1l1.3-1.8h4.4l1.3 1.8h2.1a2.2 2.2 0 0 1 2.2 2.2v8.2a2.2 2.2 0 0 1-2.2 2.2H6.4a2.2 2.2 0 0 1-2.2-2.2V8.5Z"
        fill="currentColor"
        fillOpacity="0.13"
      />
      <circle cx="12" cy="12.5" r="3.1" fill="currentColor" fillOpacity="0.16" />
    </svg>
  );
}

/** Gallery frame for attach menu */
export function IconGalleryFrame(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <rect x="3.8" y="4.5" width="16.4" height="15" rx="3" fill="currentColor" fillOpacity="0.12" />
      <circle cx="8.8" cy="9.4" r="1.4" fill="currentColor" stroke="none" />
      <path d="M4.6 16.8 9.2 12.2l3.1 3.1 2.4-2.4 4.7 4.4" />
    </svg>
  );
}

/** Paperclip loop for attach menu */
export function IconAttachClip(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path d="M16.2 7.6 9.5 14.3a2.2 2.2 0 1 0 3.1 3.1l7.1-7.1a4 4 0 1 0-5.7-5.7l-7.4 7.4a5.8 5.8 0 0 0 8.2 8.2l6.2-6.2" />
    </svg>
  );
}

/** Chat thread glyph for sidebar history */
export function IconChatThread(props: IgseekIconProps) {
  return (
    <svg {...baseProps(props)}>
      <path
        d="M5.5 6.2A2.2 2.2 0 0 1 7.7 4h8.6a2.2 2.2 0 0 1 2.2 2.2v7.4a2.2 2.2 0 0 1-2.2 2.2h-5.8L6.8 19v-3.2H7.7a2.2 2.2 0 0 1-2.2-2.2V6.2Z"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <path d="M9 9.2h6M9 12.2h3.8" strokeWidth="1.55" opacity="0.78" />
    </svg>
  );
}
