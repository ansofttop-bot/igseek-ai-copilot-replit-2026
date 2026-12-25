import type { SVGProps } from "react";

export type CustomIconProps = SVGProps<SVGSVGElement> & {
  size?: number | string;
  active?: boolean;
};

function svgBase(props: CustomIconProps) {
  const { size, active: _active, width, height, ...rest } = props;
  return {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    ...(size !== undefined ? { width: size, height: size } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...rest,
  };
}

/* ==================== SIDEBAR SIGNATURE ICONS ==================== */

export function SidebarHomeIcon(props: CustomIconProps) {
  const active = Boolean(props.active);
  return (
    <svg {...svgBase(props)}>
      <path
        d="M4.2 10.7 11.2 4.4a1.2 1.2 0 0 1 1.6 0l7 6.3v7.6a2.4 2.4 0 0 1-2.4 2.4H6.6a2.4 2.4 0 0 1-2.4-2.4v-7.6Z"
        fill="currentColor"
        fillOpacity={active ? "0.22" : "0.08"}
      />
      <path d="M9.6 20.7v-5a2.4 2.4 0 0 1 4.8 0v5" />
      <circle cx="12" cy="10.1" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SidebarAssistantIcon(props: CustomIconProps) {
  const active = Boolean(props.active);
  return (
    <svg {...svgBase(props)}>
      <path
        d="M5.2 9.8 6.4 4.4l4.1 2.6a6.4 6.4 0 0 1 3 0l4.1-2.6 1.2 5.4A7.1 7.1 0 0 1 12 20.4 7.1 7.1 0 0 1 5.2 9.8Z"
        fill="currentColor"
        fillOpacity={active ? "0.22" : "0.1"}
      />
      <circle cx="9.4" cy="12.3" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="12.3" r="1.15" fill="currentColor" stroke="none" />
      <path d="M10.4 15.6c.9.65 2.3.65 3.2 0" strokeWidth="1.6" />
    </svg>
  );
}

export function SidebarPluginsIcon(props: CustomIconProps) {
  const active = Boolean(props.active);
  return (
    <svg {...svgBase(props)}>
      <path
        d="M8.5 3.8v4.2M15.5 3.8v4.2"
        strokeWidth="1.9"
      />
      <path
        d="M6.2 8h11.6v3.2a5.8 5.8 0 0 1-11.6 0V8Z"
        fill="currentColor"
        fillOpacity={active ? "0.24" : "0.1"}
      />
      <path d="M12 17v3.4" strokeWidth="1.9" />
      <circle cx="12" cy="11.2" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SidebarMoreIcon(props: CustomIconProps) {
  const active = Boolean(props.active);
  return (
    <svg {...svgBase(props)}>
      <rect x="3.6" y="3.6" width="6.8" height="6.8" rx="2.3" fill="currentColor" fillOpacity={active ? "0.26" : "0.1"} />
      <rect x="3.6" y="13.6" width="6.8" height="6.8" rx="2.3" fill="currentColor" fillOpacity={active ? "0.26" : "0.1"} />
      <rect x="13.6" y="13.6" width="6.8" height="6.8" rx="2.3" fill="currentColor" fillOpacity={active ? "0.26" : "0.1"} />
      <path d="M17 3.5 20.5 7 17 10.5 13.5 7 17 3.5Z" fill="currentColor" fillOpacity={active ? "0.42" : "0.18"} />
    </svg>
  );
}

export function SidebarNewChatIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path d="M12.2 4.6H7.2a2.6 2.6 0 0 0-2.6 2.6v9.6a2.6 2.6 0 0 0 2.6 2.6h9.6a2.6 2.6 0 0 0 2.6-2.6v-5" />
      <path
        d="M16.4 4.3a1.85 1.85 0 0 1 2.6 2.6l-6.4 6.4-3.3.7.7-3.3 6.4-6.4Z"
        fill="currentColor"
        fillOpacity="0.2"
      />
    </svg>
  );
}

export function SidebarSearchIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <circle cx="10.8" cy="10.8" r="6.6" fill="currentColor" fillOpacity="0.09" />
      <path d="M8.4 8.3a3.2 3.2 0 0 1 3.4-.6" strokeWidth="1.4" opacity="0.65" />
      <path d="M15.8 15.8 20 20" strokeWidth="2" />
    </svg>
  );
}

export function SidebarSettingsIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path d="M10 3.8h4l.5 2.4 1.4.8 2.3-.8 2 3.5-1.8 1.7v1.6l1.8 1.7-2 3.5-2.3-.8-1.4.8-.5 2.4h-4l-.5-2.4-1.4-.8-2.3.8-2-3.5 1.8-1.7v-1.6L3.8 9.7l2-3.5 2.3.8 1.4-.8L10 3.8Z" fill="currentColor" fillOpacity={props.active ? "0.2" : "0.08"} />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function SidebarChatIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M5.4 6.3A2.1 2.1 0 0 1 7.5 4.2h9a2.1 2.1 0 0 1 2.1 2.1v7.2a2.1 2.1 0 0 1-2.1 2.1h-5.6l-3.7 3v-3H7.5a2.1 2.1 0 0 1-2.1-2.1V6.3Z"
        fill="currentColor"
        fillOpacity="0.11"
      />
      <path d="M9 9.2h6M9 12h3.8" strokeWidth="1.5" opacity="0.75" />
    </svg>
  );
}

export function SidebarEngineChatIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <rect x="3.4" y="4.6" width="17.2" height="14.8" rx="3.2" fill="currentColor" fillOpacity="0.11" />
      <path d="M8.8 9.4 6.4 12l2.4 2.6M15.2 9.4 17.6 12l-2.4 2.6M13 8.6 11 15.4" strokeWidth="1.65" />
    </svg>
  );
}

export function SidebarSavedChatIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M6.4 4.4h11.2a1.4 1.4 0 0 1 1.4 1.4v14l-7-4.1-7 4.1v-14a1.4 1.4 0 0 1 1.4-1.4Z"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <path d="M12 8.2 13.3 9.7 12 11.2 10.7 9.7 12 8.2Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ==================== LANDING SIGNATURE ICONS ==================== */

export function LandingUniversalIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M12 3.2 14.3 9.7 20.8 12l-6.5 2.3L12 20.8l-2.3-6.5L3.2 12l6.5-2.3L12 3.2Z"
        fill="currentColor"
        fillOpacity="0.16"
      />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LandingCoderIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <rect x="3" y="4.2" width="18" height="15.6" rx="3.6" fill="currentColor" fillOpacity="0.11" />
      <path d="M8.6 9.2 6 12l2.6 2.8M15.4 9.2 18 12l-2.6 2.8M13.1 8.4 10.9 15.6" />
    </svg>
  );
}

export function LandingHackerIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M12 3.4 19 6.3v5.4c0 4.5-2.9 7.8-7 9-4.1-1.2-7-4.5-7-9V6.3L12 3.4Z"
        fill="currentColor"
        fillOpacity="0.13"
      />
      <path d="M9.5 11.4 11.4 13.3 15 9.7" strokeWidth="1.9" />
    </svg>
  );
}

export function LandingMentorIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M3.2 9.4 12 5l8.8 4.4L12 13.8 3.2 9.4Z"
        fill="currentColor"
        fillOpacity="0.16"
      />
      <path d="M6.8 11.5v4.6c0 1.4 2.4 2.6 5.2 2.6s5.2-1.2 5.2-2.6v-4.6" />
      <path d="M20.2 10v5.2" />
    </svg>
  );
}

export function LandingPsyIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <circle cx="12" cy="12" r="8" fill="currentColor" fillOpacity="0.1" />
      <path d="M8.8 10.5a3.2 3.2 0 0 1 6.4 0c0 2-3.2 2.4-3.2 4.3" />
      <circle cx="12" cy="17.2" r="1.05" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LandingCreativeIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5c0-1.5-1.1-2.4-2.5-2.4h-2a1.8 1.8 0 0 1-1.8-1.8V5.9A2.4 2.4 0 0 0 12 3.5Z"
        fill="currentColor"
        fillOpacity="0.13"
      />
      <circle cx="8.2" cy="10.2" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="11.5" cy="7.8" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="7.8" cy="14.2" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LandingFilesIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M6.5 3.6h7.2l4.8 4.8v12a1.8 1.8 0 0 1-1.8 1.8H6.5a1.8 1.8 0 0 1-1.8-1.8V5.4a1.8 1.8 0 0 1 1.8-1.8Z"
        fill="currentColor"
        fillOpacity="0.13"
      />
      <path d="M13.5 3.6v4.9h4.9M8.5 13h7M8.5 16.4h4.5" />
    </svg>
  );
}

export function LandingLayersIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path d="M12 4 20.2 8.4 12 12.8 3.8 8.4 12 4Z" fill="currentColor" fillOpacity="0.18" />
      <path d="M3.8 12.4 12 16.8l8.2-4.4" />
      <path d="M3.8 16.2 12 20.6l8.2-4.4" opacity="0.72" />
    </svg>
  );
}

export function LandingWandIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path d="M4.5 19.5 15.2 8.8" strokeWidth="2.1" />
      <path
        d="M15.6 4.2 16.7 7l2.8 1.1-2.8 1.1-1.1 2.8-1.1-2.8L11.7 8.1 14.5 7l1.1-2.8Z"
        fill="currentColor"
        fillOpacity="0.22"
      />
    </svg>
  );
}

export function LandingExportIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <rect x="4" y="4" width="16" height="16" rx="4" fill="currentColor" fillOpacity="0.1" />
      <path d="M9.2 14.8 15 9M10 9h5v5" strokeWidth="1.95" />
    </svg>
  );
}

export function LandingWaveMicIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <rect x="8.6" y="3.2" width="6.8" height="10.8" rx="3.4" fill="currentColor" fillOpacity="0.16" />
      <path d="M5.6 11.2a6.4 6.4 0 0 0 12.8 0M12 17.6V21M9 21h6" />
    </svg>
  );
}

export function LandingVoiceReplyIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M4.5 9.5h3.8L13.5 5v14l-5.2-4.5H4.5a1.5 1.5 0 0 1-1.5-1.5v-2a1.5 1.5 0 0 1 1.5-1.5Z"
        fill="currentColor"
        fillOpacity="0.15"
      />
      <path d="M16.8 8.8a4.5 4.5 0 0 1 0 6.4M19.4 6.4a8 8 0 0 1 0 11.2" />
    </svg>
  );
}

export function LandingRealtimeIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <circle cx="12" cy="12" r="2.2" fill="currentColor" fillOpacity="0.35" />
      <path d="M8.1 8.1a5.5 5.5 0 0 0 0 7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8" />
      <path d="M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6" opacity="0.65" />
    </svg>
  );
}

export function LandingSpectrumIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path d="M4 10.5v3M8 7v10M12 4v16M16 7.8v8.4M20 10.5v3" strokeWidth="2.1" />
    </svg>
  );
}

export function LandingPhoneWaveIcon(props: CustomIconProps) {
  return (
    <svg {...svgBase(props)}>
      <path
        d="M6.4 4.5h3l1.3 3.8-1.9 1.6a10.6 10.6 0 0 0 5.3 5.3l1.6-1.9 3.8 1.3v3a1.8 1.8 0 0 1-1.9 1.8C10.2 19 5 13.8 4.6 6.4A1.8 1.8 0 0 1 6.4 4.5Z"
        fill="currentColor"
        fillOpacity="0.15"
      />
      <path d="M14.5 5.2a4.6 4.6 0 0 1 4.3 4.3" opacity="0.72" />
    </svg>
  );
}

/* ==================== WORKSPACE CONTROL GLYPHS ====================
   The same 24-unit signature grid as the existing IGseek illustrations.
   Controls are monochrome and optically centred; the parent button owns
   colour, size, state, accessible name and focus. No bitmap or font assets. */
const controlBase = (props: CustomIconProps) => svgBase({
  size: 24,
  "aria-hidden": true,
  focusable: false,
  ...props,
});

export function ControlMenuIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="menu">
    <path d="M4.6 8.1h14.8M4.6 15.9h10.2" />
  </svg>;
}

export function ControlBackIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="back">
    <path d="M10.5 5.5 4 12l6.5 6.5M4.3 12H20" />
  </svg>;
}

export function ControlChevronDownIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="chevron-down">
    <path d="m7.1 9.7 4.9 4.9 4.9-4.9" />
  </svg>;
}

export function ControlChevronRightIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="chevron-right">
    <path d="m9.7 7.1 4.9 4.9-4.9 4.9" />
  </svg>;
}

// Keep the already-established IGseek Wave and microphone silhouettes.
export function ControlWaveIcon(props: CustomIconProps) {
  return <LandingSpectrumIcon {...controlBase(props)} data-igseek-icon="wave" />;
}
export function ControlMicIcon(props: CustomIconProps) {
  return <LandingWaveMicIcon {...controlBase(props)} data-igseek-icon="mic" />;
}

export function ControlMicOffIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="mic-off">
    <path d="M15.4 11.4V6.6a3.4 3.4 0 0 0-5.8-2.4M8.6 9.3v1.3a3.4 3.4 0 0 0 4.7 3.1M5.6 11.2a6.4 6.4 0 0 0 10.1 5.2M18.4 11.2a6.4 6.4 0 0 1-.7 2.9M12 17.6V21M9 21h6M4 4l16 16" />
  </svg>;
}

export function ControlPlusIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="plus">
    <path d="M12 4.9v14.2M4.9 12h14.2" />
  </svg>;
}

export function ControlSendIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="send">
    <path d="M5.8 11.4 12 5.2l6.2 6.2M12 5.2v13.6" strokeWidth="2.1" />
  </svg>;
}

export function ControlStopIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="stop">
    <rect x="6" y="6" width="12" height="12" rx="2.2" fill="currentColor" stroke="none" />
  </svg>;
}

export function ControlAttachmentIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="attachment">
    <path d="m8.1 12.8 6.2-6.2a3.3 3.3 0 0 1 4.6 4.7L10.8 19.4a4.9 4.9 0 0 1-6.9-6.9l8.4-8.4M8.1 12.8a1.8 1.8 0 0 0 2.6 2.6l6.2-6.2" />
  </svg>;
}

export function ControlExpandIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="expand">
    <path d="M4.8 9.7V4.8h4.9M14.3 19.2h4.9v-4.9M4.8 4.8l5.5 5.5m3.4 3.4 5.5 5.5" />
  </svg>;
}

export function ControlCloseIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="close">
    <path d="m6.6 6.6 10.8 10.8m0-10.8L6.6 17.4" />
  </svg>;
}

export function ControlMoreIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="more">
    <circle cx="12" cy="5.8" r="1.45" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.45" fill="currentColor" stroke="none" />
    <circle cx="12" cy="18.2" r="1.45" fill="currentColor" stroke="none" />
  </svg>;
}

export function ControlCheckIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="check">
    <path d="m5.4 12.4 4.4 4.3 8.8-9.4" strokeWidth="2" />
  </svg>;
}

export function ControlGlobeIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="globe">
    <circle cx="12" cy="12" r="8.5" fill="currentColor" fillOpacity={props.active ? "0.15" : "0.04"} />
    <ellipse cx="12" cy="12" rx="3.6" ry="8.4" />
    <path d="M4 12h16M6.3 7.6h11.4M6.3 16.4h11.4" strokeWidth="1.35" />
  </svg>;
}

export function ControlImageIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="image">
    <rect x="3.8" y="4.8" width="16.4" height="14.4" rx="3" fill="currentColor" fillOpacity={props.active ? "0.2" : "0.07"} />
    <circle cx="15.7" cy="8.7" r="1.4" fill="currentColor" stroke="none" />
    <path d="m4.7 16.5 4.6-4.8 3.2 3.3 2-2 4.8 4.5" />
  </svg>;
}

export function ControlFolderIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="folder">
    <path d="M3.3 7.1A2.2 2.2 0 0 1 5.5 4.9h4.2l2.2 2.3h6.6a2.2 2.2 0 0 1 2.2 2.2v7.5a2.2 2.2 0 0 1-2.2 2.2h-13a2.2 2.2 0 0 1-2.2-2.2V7.1Z" fill="currentColor" fillOpacity={props.active ? "0.2" : "0.07"} />
    <path d="M3.5 10.1h17" strokeWidth="1.35" opacity=".8" />
  </svg>;
}

export function ControlLibraryIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="library">
    <rect x="3.9" y="4.4" width="4.9" height="15.2" rx="1.2" fill="currentColor" fillOpacity=".1" />
    <rect x="9.6" y="4.4" width="4.8" height="15.2" rx="1.2" fill="currentColor" fillOpacity=".13" />
    <path d="m15.4 5.8 3.9-.9 2.2 13.7-4 .8-2.1-13.6Z" fill="currentColor" fillOpacity=".08" />
    <path d="M5.2 16.5h2.3m3.3 0H13" strokeWidth="1.3" />
  </svg>;
}

export function ControlBookIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="book">
    <path d="M12 6.7C9.4 4.5 6.4 4.4 3.7 5.4v13c3-.9 5.8-.5 8.3 1.2 2.5-1.7 5.3-2.1 8.3-1.2v-13c-2.7-1-5.7-.9-8.3 1.3Z" fill="currentColor" fillOpacity={props.active ? "0.2" : "0.07"} />
    <path d="M12 6.7v12.7M6.4 9.1h2.8m5.6 0h2.8" strokeWidth="1.4" />
  </svg>;
}

export function ControlFilmIcon(props: CustomIconProps) {
  return <svg {...controlBase(props)} data-igseek-icon="film">
    <rect x="3.8" y="4.7" width="16.4" height="14.6" rx="2.6" fill="currentColor" fillOpacity=".08" />
    <path d="M8 5v14m8-14v14M4 9h4m-4 6h4m8-6h4m-4 6h4" strokeWidth="1.45" />
  </svg>;
}
