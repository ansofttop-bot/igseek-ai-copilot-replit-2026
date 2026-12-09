export const VIDEO_MODEL_IDS = Object.freeze([
  "alibaba/wan-2.6",
  "google/veo-3.1-fast",
  "bytedance/seedance-2.0-fast",
]);

export function canUseFastChatWorkspace(workspace) {
  return workspace !== "engine";
}

export function resolveVideoModel(model) {
  if (model == null || model === "") return VIDEO_MODEL_IDS[0];
  if (VIDEO_MODEL_IDS.includes(model)) return model;
  throw new Error(`Unsupported video model: ${model}`);
}

export function getVideoApiCredentials(env = process.env) {
  return {
    apiKey: String(env.APIMIRA_API_KEY || "").trim(),
    baseUrl: String(env.APIMIRA_BASE_URL || "https://apimira.com/v1").trim().replace(/\/+$/, ""),
  };
}

export function normalizeCodeVideoSpec(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 60) return null;
  if (!Number.isFinite(value.bpm) || value.bpm < 96 || value.bpm > 150) return null;
  if (typeof value.accent !== "string" || !/^#[0-9a-f]{6}$/i.test(value.accent)) return null;
  if (!Array.isArray(value.scenes) || value.scenes.length < 4 || value.scenes.length > 5) return null;

  const scenes = value.scenes.map((scene) => {
    if (!scene || typeof scene !== "object" || Array.isArray(scene)) return null;
    if (![scene.bg, scene.fg, scene.accent].every((color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color))) return null;
    if (!Number.isFinite(scene.duration) || scene.duration < 1.5 || scene.duration > 5) return null;
    if (typeof scene.headline !== "string" || !scene.headline.trim() || scene.headline.length > 40) return null;
    if (typeof scene.sub !== "string" || scene.sub.length > 90) return null;
    if (!["slash", "counter", "strobe", "shutter"].includes(scene.style)) return null;
    if (scene.metric !== undefined && typeof scene.metric !== "string" && typeof scene.metric !== "number") return null;

    return {
      bg: scene.bg,
      fg: scene.fg,
      accent: scene.accent,
      duration: scene.duration,
      headline: scene.headline,
      sub: scene.sub,
      style: scene.style,
      metric: scene.metric === undefined ? "" : String(scene.metric).slice(0, 20),
    };
  });
  if (scenes.some((scene) => scene === null)) return null;

  return {
    title: value.title.trim(),
    bpm: value.bpm,
    accent: value.accent,
    scenes,
  };
}
