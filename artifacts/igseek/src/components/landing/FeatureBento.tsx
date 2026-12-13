import type { ReactNode } from "react";
import { ArrowUpRight, AudioLines, Brain, Code2, Layers, MessageSquare, Wand2, Zap } from "lucide-react";

type FeatureKey = "engine" | "wave" | "models";
type Feature = {
  id: string;
  title: string;
  description: string;
  icon: typeof Code2;
  panel?: FeatureKey;
};

const features: Feature[] = [
  { id: "engine", title: "Engine", description: "Vibe-code entire projects.", icon: Code2, panel: "engine" },
  { id: "wave", title: "Wave", description: "Real-time AI voice conversation.", icon: AudioLines, panel: "wave" },
  { id: "models", title: "Models", description: "Three IGseek models + R1.", icon: Brain, panel: "models" },
  { id: "skills", title: "Skills", description: "Choose specialized instructions for your task.", icon: Layers },
  { id: "video", title: "Video Studio", description: "Create motion with code or supported cloud tools.", icon: Wand2 },
  { id: "images", title: "Image search", description: "Explore real images and their sources in chat.", icon: MessageSquare },
  { id: "flow", title: "Flow", description: "Organize repeatable work in one place.", icon: Zap },
];

function FeatureArt({ id }: { id: string }) {
  // Decorative illustrations, not simulated application controls.
  return <span className="ig-bento-art" data-art={id} aria-hidden="true">
    {id === "engine" ? <span className="ig-bento-code"><span>src/</span><i /><i /><i /><i /></span>
      : id === "wave" ? <span className="ig-bento-wave">{[28, 48, 34, 76, 100, 58, 84, 36, 62, 24, 42].map((h, i) => <i key={i} style={{ height: h + "%" }} />)}</span>
      : id === "models" ? <span className="ig-bento-orbit"><i /><i /><i /><Brain size={28} /></span>
      : <span className="ig-bento-glyph"><i /><i /><i /></span>}
  </span>;
}

function FeatureTile({ feature, t, onOpen }: { feature: Feature; t: (key: string) => string; onOpen: (key: FeatureKey) => void }) {
  const Icon = feature.icon;
  const panel = feature.panel;
  const body: ReactNode = <>
    <FeatureArt id={feature.id} />
    <span className="ig-bento-copy">
      <span className="ig-bento-icon"><Icon size={20} aria-hidden="true" /></span>
      <span className="ig-bento-name">{t(feature.title)}</span>
      <span className="ig-bento-description">{t(feature.description)}</span>
    </span>
    {panel && <ArrowUpRight className="ig-bento-arrow" size={20} aria-hidden="true" />}
  </>;
  const className = "ig-system-tile ig-spot";
  return panel
    ? <button type="button" className={className} data-feature={feature.id} onClick={() => onOpen(panel)}>{body}</button>
    : <article className={className} data-feature={feature.id}>{body}</article>;
}

/** Original implementation: Magic UI bento hierarchy and React Bits-style visual accents. */
export function FeatureBento({ t, onOpen }: { t: (key: string) => string; onOpen: (key: FeatureKey) => void }) {
  return <section className="ig-system-features ig-ux-tour" aria-labelledby="ig-features-heading">
    <h2 id="ig-features-heading" className="font-serif-i">{t("Features")}</h2>
    <div className="ig-system-bento">
      {features.map(feature => <FeatureTile key={feature.id} feature={feature} t={t} onOpen={onOpen} />)}
    </div>
  </section>;
}
