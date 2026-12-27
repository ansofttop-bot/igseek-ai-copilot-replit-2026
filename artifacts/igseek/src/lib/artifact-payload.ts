import { CAST_LANGUAGE, parseCastProposal } from "./cast-contract";
import { isInteractiveFeatureLanguage } from "./interactive-feature-intent";
import { readInteractiveContent } from "./interactive-feature-artifact";
import { SCHEDULE_SCENARIO_KIND, SCHEDULE_SCENARIO_LANGUAGE, parseScheduleScenario } from "./schedule-scenario";
import { GUIDED_LANGUAGE, parseGuidedStep } from "./guided-choices";
type ArtifactBase = { id: string; title: string; description?: string };
export type Artifact = ArtifactBase & (
  { kind: "guided_choices"; language: typeof GUIDED_LANGUAGE; content: string; byteLength?: undefined } |
  { kind: typeof SCHEDULE_SCENARIO_KIND; language: typeof SCHEDULE_SCENARIO_LANGUAGE; content: string; byteLength?: undefined } |
  { kind?: undefined; language: string; content: string; byteLength?: undefined } |
  { kind: "workspace_zip"; language: "zip"; content: ""; byteLength: number } |
  { kind: "workspace_file"; language: "text"; content: ""; byteLength: number }
);

// Artifact bodies from the SSE stream are offered only as explicit downloads.
// Do not truncate silently or render the generated file as HTML.
export function readArtifactFrame(raw: string, origin?: "guided-turn"): Artifact | null {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value.id !== "string" || !value.id.trim() || value.id.length > 256 ||
        typeof value.title !== "string" || !value.title.trim() || value.title.length > 512 ||
        typeof value.language !== "string" || value.language.length > 64 ||
        typeof value.content !== "string" || value.content.length > 512_000) return null;
    // A language hint alone must never enable a card with a Send action.
    if (value.kind === "guided_choices" || value.language.trim().toLowerCase() === GUIDED_LANGUAGE) {
      if (origin !== "guided-turn" || value.kind !== "guided_choices" || value.language !== GUIDED_LANGUAGE ||
          !Object.keys(value).every(k=>["kind","id","title","language","content"].includes(k))) return null;
      const step = parseGuidedStep(value.content);
      if (!step) return null;
      return { id: value.id, title: "Guided choices", kind: "guided_choices",
        language: GUIDED_LANGUAGE, content: JSON.stringify(step) };
    }
    // A generic create_artifact (or fenced text) is never an optimizer receipt.
    if (value.kind === SCHEDULE_SCENARIO_KIND || value.language === SCHEDULE_SCENARIO_LANGUAGE) {
      if (value.kind !== SCHEDULE_SCENARIO_KIND || value.language !== SCHEDULE_SCENARIO_LANGUAGE ||
          !parseScheduleScenario(value.content)) return null;
      return {id:value.id, title:"Scenario Lab", kind:SCHEDULE_SCENARIO_KIND, language:SCHEDULE_SCENARIO_LANGUAGE, content:value.content};
    }
    if (value.kind !== undefined && value.kind !== null) return null;
    if(value.language.trim().toLowerCase()===CAST_LANGUAGE) {
      if(value.language!==CAST_LANGUAGE)return null;
      const proposal=parseCastProposal(value.content);
      if(!proposal)return null;
      return {id:value.id,title:"Cast",language:CAST_LANGUAGE,content:JSON.stringify(proposal)};
    }
    if(isInteractiveFeatureLanguage(value.language)) {
      const content=readInteractiveContent(value.language,value.content);
      if(!content)return null;
      return {id:value.id,title:value.title,language:value.language,content};
    }
    return { id: value.id, title: value.title, language: value.language, content: value.content, ...(typeof value.description==="string"&&value.description.length<=1000?{description:value.description}:{}) };
  } catch { return null; }
}
