import { isValidUltraModelId } from "./deepseek-models.ts";

export const FREEDOM_PROFILE = { id: "freedom", name: "IGseek Freedom", shortName: "Freedom" } as const;

declare const __IGSEEK_HAS_FREEDOM_STYLE__: boolean;

// An empty or rejected configuration leaves the request identical to Auto.
export function freedomReplyProfile(selected: boolean) {
  return selected && typeof __IGSEEK_HAS_FREEDOM_STYLE__ !== "undefined" && __IGSEEK_HAS_FREEDOM_STYLE__
    ? { replyProfile: FREEDOM_PROFILE.id } : {};
}

// Everyone can switch local profiles. A provider override still requires Ultra.
export function canSelectModelChoice(choice: string, isUltra: boolean) {
  return choice === "" || choice === FREEDOM_PROFILE.id || (isUltra && isValidUltraModelId(choice));
}

// This device preference also holds legacy flagship IDs. Only an allowlisted
// provider ID can reach a request. Auto and Freedom both leave it unset.
export function resolveModelChoice(choice: string | null) {
  const id = choice?.trim();
  return {
    freedomSelected: id === FREEDOM_PROFILE.id,
    // Keep an existing flagship preference during tier hydration. Request sites
    // still require isUltra, and Free-only workflows also check this preference.
    ultraModel: isValidUltraModelId(id) ? id : "",
  };
}
