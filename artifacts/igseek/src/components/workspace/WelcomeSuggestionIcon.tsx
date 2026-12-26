import { useId, type ReactNode } from "react";
import type { WelcomeTopic } from "@/lib/welcome-suggestions";
import "./welcome-illustration.css";

type Props = { id: string; topic: WelcomeTopic };

// Original small-scale illustrations. Each action has its own silhouette;
// all share a single optical grid, two material gradients and fixed footprint.
export function WelcomeSuggestionIcon({ id, topic }: Props) {
  const uid = "ig-idea-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const body = `url(#${uid}-body)`;
  const glass = `url(#${uid}-glass)`;
  const rim = "var(--idea-rim)";
  const dark = "var(--idea-deep)";
  const bright = "var(--idea-bright)";
  const paper = "var(--idea-paper)";
  const ink = "var(--idea-ink)";
  const detail = "var(--idea-detail)";
  const check = (d = "M18 22l3 3 6-7") => <path d={d} fill="none" stroke={bright} strokeWidth="2.4" />;
  const card = (x=6,y=5,w=26,h=30) => <rect x={x} y={y} width={w} height={h} rx="4" fill={paper} stroke={rim}/>;
  const lines = (d: string) => <path d={d} fill="none" stroke={detail} strokeWidth="1.7"/>;
  const terminal = (w=30,h=23) => <>
    <rect x="4" y="7" width={w} height={h} rx="4.5" fill={dark} stroke={rim}/>
    <path d={`M8 7h${w-8}a4 4 0 0 1 4 4v3H4v-3a4 4 0 0 1 4-4Z`} fill={body}/>
    <path d="M8 10.5h1.2m3 0h1.2" stroke={bright} strokeWidth="1.5"/>
  </>;
  const badge = (x:number,y:number) => <>
    <circle cx={x} cy={y} r="7" fill={dark} stroke={rim}/>
    <circle cx={x} cy={y} r="5.6" fill={body}/>
  </>;
  const sparkle = (x:number,y:number,r:number) => <path d={`M${x} ${y-r} Q${x+1} ${y-1} ${x+r} ${y}Q${x+1} ${y+1} ${x} ${y+r}Q${x-1} ${y+1} ${x-r} ${y}Q${x-1} ${y-1} ${x} ${y-r}Z`} fill={bright} stroke={rim} strokeWidth="1.1"/>;
  const lens = (x:number,y:number,r:number) => <>
    <path d={`M${x+r*.7} ${y+r*.7}l4.5 4.5`} stroke={rim} strokeWidth="5.5"/>
    <path d={`M${x+r*.7} ${y+r*.7}l4.5 4.5`} stroke={body} strokeWidth="3.1"/>
    <circle cx={x} cy={y} r={r} fill={glass} stroke={rim} strokeWidth="2"/>
    <path d={`M${x-r*.55} ${y-1}q1-${r*.55} ${r*.7}-${r*.55}`} fill="none" stroke={bright} strokeWidth="1.5"/>
  </>;
  const pencil = <>
    <path d="M16 33.5 18 26 31.5 12.5a3 3 0 0 1 4.2 4.2L22 30.5Z" fill={body} stroke={rim}/>
    <path d="m18 26 4 4.5-6 3Z" fill={paper}/>
    <path d="m20 27 12.5-12.5m-4.5 2 4 4" stroke={bright} strokeWidth="1.3"/>
  </>;
  const artById: Record<string, () => ReactNode> = {
    "code-debug": () => <>
      {terminal(29,25)}
      <path d="m13 19-4 3 4 3m5-7 4 4-4 4" stroke={bright} fill="none" strokeWidth="1.9"/>
      {lens(27,25,7.6)}
      <ellipse cx="27" cy="25" rx="2.3" ry="3" fill={dark}/>
      <path d="M25 22.5l-1-1m5 1 1-1M23.5 24h7m-7 3h7" stroke={dark} strokeWidth="1.3"/>
    </>,
    "code-build": () => <>
      {terminal(29,25)}
      <rect x="8" y="17" width="12" height="10" rx="2.5" fill={glass}/>
      {lines("M24 18h5m-5 4h3")}
      {badge(29,27)}
      <path d="M26 27h6m-3-3v6" stroke={bright} strokeWidth="2.3"/>
    </>,
    "code-review": () => <>
      {terminal(29,25)}
      <path d="m13 18-4 4 4 4m5-9-2 10m5-9 4 4-4 4" stroke={bright} strokeWidth="1.7" fill="none"/>
      {badge(29,29)}{check("m26 29 2 2 4-4")}
    </>,
    "learn-practice": () => <>
      <circle cx="18" cy="22" r="13.8" fill={body} stroke={rim}/>
      <circle cx="18" cy="22" r="10.1" fill={paper}/>
      <circle cx="18" cy="22" r="6.8" fill={body} stroke={rim}/>
      <circle cx="18" cy="22" r="3.2" fill={bright}/>
      <path d="m18 22 13-13" stroke={dark} strokeWidth="2.7"/>
      <path d="m26 14 2-7 6-3-1 6-5 5Z" fill={glass} stroke={rim}/>
    </>,
    "learn-explain": () => <>
      <path d="M12 18a10.5 10.5 0 1 1 18 7c-2 2-3 3.5-3 5.2H16.8c0-2-1-3.5-3-5.3A10 10 0 0 1 12 18Z" fill={body} stroke={rim}/>
      <path d="M16 17c0-3 3-5.5 6-6" fill="none" stroke={bright} strokeWidth="2.3"/>
      <path d="m18 20 4 4 4-4m-4 4v6" fill="none" stroke={dark} strokeWidth="1.8"/>
      <path d="M17 30h10v3l-2 2h-6l-2-2Z" fill={dark} stroke={rim}/>
      <path d="M19 32h6" stroke={bright}/>
      <path d="M5 18h3M8 8l2.5 3M22 2v3M35 10l-2 2M35 20h3" stroke={detail} strokeWidth="2"/>
    </>,
    "learn-summary": () => <>
      <path d="M4 8q9-2 16 3 7-5 16-3v23q-9-2-16 3-7-5-16-3Z" fill={dark} stroke={rim}/>
      <path d="M6 6q8-2 14 4 6-6 14-4v23q-7-1-14 3-7-4-14-3Z" fill={paper} stroke={rim}/>
      <path d="M20 11v20" stroke={detail}/>
      {lines("M9 13q4 0 7 2m-7 3q4 0 7 2m-7 3q4 0 7 2m8-4q3-2 7-2m-7 7q3-2 7-2")}
      <path d="M25 6h5v11.5l-2.5-2-2.5 2Z" fill={body} stroke={rim}/>
    </>,
    "write-revise": () => <>
      <rect x="10" y="6" width="22" height="28" rx="3" fill={body} stroke={rim} transform="rotate(8 21 20)"/>
      {card(5,4,24,29)}
      <path d="M10 10h13m-13 6h14m-14 6h8" stroke={detail} strokeWidth="2" fill="none"/>
      {pencil}
    </>,
    "write-outline": () => <>
      <rect x="11" y="7" width="21" height="28" rx="3" fill={body} stroke={rim}/>
      {card(5,4,24,28)}
      <path d="M10 11h13" stroke={dark} strokeWidth="3"/>
      <path d="M10 19h2m4 0h8m-14 6h2m4 0h8" stroke={detail} strokeWidth="1.7"/>
      {sparkle(31,8,4)}
    </>,
    "write-rephrase": () => <>
      <path d="M5 8h20a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H14l-7 5v-5H5a3 3 0 0 1-3-3V12a4 4 0 0 1 3-4Z" fill={body} stroke={rim}/>
      <path d="M15 17h17a4 4 0 0 1 4 4v9a3 3 0 0 1-3 3h-2v4l-6-4H15a3 3 0 0 1-3-3v-9a4 4 0 0 1 3-4Z" fill={paper} stroke={rim}/>
      <path d="M7 13h16M7 18h5" stroke={bright} strokeWidth="1.8"/>
      {lines("M17 23h14m-14 5h10")}
    </>,
    "plan-week": () => <>
      {card(5,8,30,27)}
      <rect x="5" y="8" width="30" height="9" rx="4" fill={body}/>
      <path d="M13 5v7m14-7v7" stroke={rim} strokeWidth="2.4"/>
      <path d="M13 5v6m14-6v6" stroke={bright} strokeWidth="1"/>
      <path d="M11 22h3m5 0h3m5 0h3M11 28h3m5 0h3m5 0h3" stroke={detail} strokeWidth="2.6"/>
      {badge(29,29)}{check("m26 29 2 2 4-4")}
    </>,
    "plan-next": () => <>
      <path d="M5 24h10v10H5Z" fill={paper} stroke={rim}/>
      <path d="M15 17h10v17H15Z" fill={glass} stroke={rim}/>
      <path d="M25 10h10v24H25Z" fill={body} stroke={rim}/>
      <path d="M7 25l2-3h4l2 2M16 18h8m2-7h8" stroke={bright} fill="none"/>
      <path d="m7 18 10-10 5 2 7-6m-6 0h6v6" stroke={rim} strokeWidth="4" fill="none"/>
      <path d="m7 18 10-10 5 2 7-6m-6 0h6v6" stroke={bright} strokeWidth="2.2" fill="none"/>
    </>,
    "plan-priorities": () => <>
      {card(7,4,27,32)}
      <rect x="11" y="10" width="18" height="6" rx="2.5" fill={body} stroke={rim}/>
      <path d="M12 22h12m-12 6h8" stroke={detail} strokeWidth="3"/>
      <path d="M14 13h11" stroke={bright} strokeWidth="1.5"/>
      <path d="M29 24v11m0-11 7 3-7 2" fill={body} stroke={rim} strokeWidth="1.8"/>
    </>,
    "research-facts": () => <>
      <rect x="6" y="6" width="23" height="28" rx="3" fill={body} stroke={rim} transform="rotate(-7 17.5 20)"/>
      {card(8,4,23,29)}
      {lines("M12 11h14m-14 6h11m-11 6h7")}
      {lens(27,25,8)}
    </>,
    "research-compare": () => <>
      <path d="M20 7v24m-12 1h24M8 12h24" stroke={rim} strokeWidth="4.2"/>
      <path d="M20 7v24m-12 1h24M8 12h24" stroke={body} strokeWidth="2.5"/>
      <circle cx="20" cy="8" r="3" fill={bright} stroke={rim}/>
      <path d="m10 13-6 13h12Zm20 0-6 13h12Z" stroke={detail} fill="none" strokeWidth="1.7"/>
      <path d="M3 25h14q-1 6-7 6t-7-6Zm20 0h14q-1 6-7 6t-7-6Z" fill={body} stroke={rim}/>
      <path d="M6 27h7m13 0h7" stroke={bright}/>
    </>,
    "research-verify": () => <>
      <circle cx="20" cy="20" r="15.3" fill={body} stroke={rim}/>
      <circle cx="20" cy="20" r="11.6" fill={paper} stroke={rim}/>
      <path d="M20 10.5v3m0 13v3m-9.5-9.5h3m13 0h3" stroke={detail}/>
      <path d="m24 13.5-2.2 8.3-7.8 4.7 2.2-8.3Z" fill={body} stroke={rim}/>
      {badge(29,29)}{check("m26 29 2 2 4-4")}
    </>,
    "create-concept": () => <>
      <path d="M20 5C9 4 3 12 4 23c1 10 8 13 14 12 5 0 3-5 7-6 2 0 4 3 8-1 7-8-2-23-13-23Z" fill={body} stroke={rim}/>
      <circle cx="12" cy="14" r="3" fill={bright}/><circle cx="19" cy="10" r="2.7" fill="var(--idea-warm)"/>
      <circle cx="26" cy="13" r="3" fill="var(--idea-cool)"/><circle cx="10" cy="22" r="3" fill={dark}/>
      <ellipse cx="20" cy="25" rx="3.8" ry="3.1" fill={paper} stroke={rim}/>
      <path d="M22 33c1-5 4-5 6-5l7-21q2-4 2-1l-5 24q-2 5-10 3Z" fill={glass} stroke={rim}/>
      <path d="m29 27 3-9" stroke={bright} strokeWidth="1.5"/>
    </>,
    "create-ideas": () => <>
      <path d="M20 4c1 10 5 14 15 16-10 1-14 6-15 16C19 26 15 21 5 20 15 18 19 14 20 4Z" fill={body} stroke={rim}/>
      <path d="M20 11c1 5 3 7 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-2 8-4 9-9Z" fill={bright}/>
      {sparkle(7,7,5)}{sparkle(33,8,3.8)}{sparkle(33,32,5)}
    </>,
    "create-story": () => <>
      <rect x="5" y="8" width="30" height="25" rx="4" fill={dark} stroke={rim}/>
      <rect x="11" y="12" width="18" height="17" rx="3" fill={glass}/>
      <path d="m18 16 7 5-7 5Z" fill={body} stroke={rim}/>
      <path d="M8 12v2m0 4v2m0 4v2m24-14v2m0 4v2m0 4v2" stroke={bright} strokeWidth="2.5"/>
      {sparkle(31,8,5)}
    </>,
    "data-table": () => <>
      {card(4,6,32,29)}
      <rect x="8" y="10" width="24" height="5" rx="1.5" fill={body}/>
      <path d="M8 17h24v13H8Z" fill={glass} stroke={rim}/>
      <path d="M20 17h12v6h-12Zm-12 6h12v7H8Z" fill={body}/>
      <path d="M14 17v13m6-13v13m6-13v13M8 23h24" stroke={rim} strokeWidth="1.3"/>
      <path d="M11 12.4h9" stroke={bright} strokeWidth="1.3"/>
    </>,
    "data-calc": () => <>
      <rect x="8" y="3" width="24" height="34" rx="5" fill={body} stroke={rim}/>
      <rect x="11.5" y="7" width="17" height="8" rx="2" fill={dark}/>
      <path d="M21 11h4m-7 0h1" stroke={bright} strokeWidth="2"/>
      <g fill={paper}>
        <rect x="12" y="19" width="4" height="4" rx="1.2"/><rect x="18" y="19" width="4" height="4" rx="1.2"/>
        <rect x="12" y="25" width="4" height="4" rx="1.2"/><rect x="18" y="25" width="4" height="4" rx="1.2"/>
        <rect x="12" y="31" width="10" height="3" rx="1.2"/>
      </g>
      <rect x="24" y="19" width="4" height="15" rx="1.4" fill={dark}/>
      <path d="M25 26h2m-1-1v2" stroke={bright}/>
    </>,
    "data-visual": () => <>
      {card(4,5,32,30)}
      <path d="M9 10v20h23" stroke={detail} strokeWidth="1.7" fill="none"/>
      <rect x="13" y="23" width="5.5" height="7" rx="1.6" fill={glass}/>
      <rect x="20" y="18" width="5.5" height="12" rx="1.6" fill={body}/>
      <rect x="27" y="11" width="5" height="19" rx="1.6" fill={dark}/>
      <path d="m12 18 9-4 7-6" stroke={rim} strokeWidth="3.4" fill="none"/>
      <path d="m12 18 9-4 7-6" stroke={bright} strokeWidth="1.7" fill="none"/>
    </>,
    "general-brainstorm": () => <>
      <path d="M7 9h19a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5H15l-7 5v-5a5 5 0 0 1-5-5v-9a5 5 0 0 1 4-5Z" fill={body} stroke={rim}/>
      <path d="M9 12h15m-15 11h10" stroke={bright} strokeWidth="1.6"/>
      {sparkle(16,18,6)}{sparkle(31,9,6)}{sparkle(32,29,4)}
    </>,
    "general-review": () => <>
      <path d="M8 8h11v4c-4-.5-5 5-.5 6h4v11H8a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3Z" fill={body} stroke={rim}/>
      <path d="M23 11h9a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H21V22c-4 1-6-2-6-4 0-2 3-4 6-3v-4Z" fill={glass} stroke={rim}/>
      <path d="M8 12h7m12 4h5m-4 12h3" stroke={bright} fill="none"/>
    </>,
    "general-start": () => <>
      <path d="M18 23c-7-3-12 4-11 8l11-3m4-3c3 7-4 12-8 11l3-10" fill={body} stroke={rim}/>
      <path d="M10 27C9 17 21 5 35 5c0 14-12 26-22 25Z" fill={paper} stroke={rim}/>
      <path d="M26 7q3 6 7 7l2-9Z" fill={body} stroke={rim}/>
      <circle cx="23" cy="17" r="4.7" fill={glass} stroke={rim}/>
      <path d="M20.5 17q0-2 2.4-2.4M8 31 4 36m7-3-2 4" stroke={bright} strokeWidth="1.6" fill="none"/>
    </>,
  };
  const topicFallback: Record<WelcomeTopic, string> = {
    code:"code-build", learn:"learn-explain", write:"write-outline", plan:"plan-next",
    research:"research-facts", create:"create-ideas", data:"data-visual", general:"general-start",
  };
  return (
    <svg className="ig-welcome-illustration" data-topic={topic} data-idea={id}
      width="1em" height="1em" viewBox="0 0 40 40" aria-hidden="true" focusable="false"
      fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      <defs>
        <linearGradient id={uid+"-body"} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="var(--idea-highlight)"/><stop offset="1" stopColor="var(--idea-tone)"/>
        </linearGradient>
        <linearGradient id={uid+"-glass"} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={paper}/><stop offset="1" stopColor="var(--idea-glass)"/>
        </linearGradient>
      </defs>
      <ellipse cx="20" cy="36.5" rx="14" ry="1.7" fill={ink} opacity=".1"/>
      {(artById[id] ?? artById[topicFallback[topic]])()}
    </svg>
  );
}
