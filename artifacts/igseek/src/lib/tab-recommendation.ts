// The model chooses a workspace, never an address, prompt, file or command.
// A navigation card has no authority to open anything or to carry conversation data.
export const RECOMMENDABLE_TABS = ["chat", "assistant", "engine", "flow", "library", "saved"] as const;
export type RecommendedTab = typeof RECOMMENDABLE_TABS[number];
export type OriginTab = "chat" | "assistant" | "engine";
export type TabRecommendation = { targetTab: RecommendedTab };
export const isRecommendedTab = (value: unknown): value is RecommendedTab =>
  RECOMMENDABLE_TABS.some(tab => value === tab);

// Also accepts pre-existing cards. Discard legacy suggestedPrompt/title/reason,
// any URL, and any extra model/storage fields, even if a legacy record contains them.
export function readTabRecommendation(value: unknown, origin: OriginTab): TabRecommendation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const targetTab = (value as Record<string, unknown>).targetTab;
  return isRecommendedTab(targetTab) && targetTab !== origin ? { targetTab } : null;
}

const noRouting = /(?:do not|don't|don’t|never)\s+(?:switch|open|move|recommend|suggest|redirect)|stay (?:in|here)|keep (?:me )?(?:in|here)|не (?:переход|переходи|предлагай|открывай|переключай)|(?:останемся|останься|оставайся|продолжай|делай|сделай) (?:только )?(?:здесь|тут)|без переход|sin cambiar|no cambies|reste ici|sans changer|لا تنتقل|ابق هنا/iu;
export const declinesTabRecommendations = (text: string) => noRouting.test(text);
const explicit = /^(?:(?:please|пожалуйста|por favor|merci de)\s*[,،]?\s*)?(?:open|switch(?: me)? to|take me to|go to|открой(?:те)?|перейди(?:те)?|переключи(?:сь|те)?|переведи меня|abre|abrir|cambia a|ouvre|ouvrir|passe|افتح|انتقل)\s+(?:(?:the|my|a|la|el|le|les|à|al|en|to|в|во|к|на|мою|мой|вкладк[уе]|раздел|режим|tab|section|pestaña|onglet|إلى)\s+){0,4}/iu;
const tabName: [RecommendedTab, RegExp][] = [
  ["flow", /^(?:assistant[: ]+plans|plans?(?: tab)?|flow|планы(?: помощника| ассистента)?|планам|флоу|planes|plans|الخطط)$/iu],
  ["chat", /^(?:chat|чат|чату|tchat|الدردشة|المحادثة)$/iu],
  ["assistant", /^(?:kitsun|assistant(?:e)?|agent|ассистент[ау]?|помощник[ау]?|кицун|asistente|المساعد)$/iu],
  ["engine", /^(?:engine(?: studio)?|энжин|движок|ide|редактор проектов|المحرّك)$/iu],
  ["library", /^(?:library|библиотек[ауе]|biblioteca|bibliothèque|المكتبة)$/iu],
  ["saved", /^(?:saved|bookmarks|сохран[её]нно[ем]|закладки|guardados|favoris|المحفوظات)$/iu],
];

const build = /(?:\b(?:build|implement|develop|create|make|construye|crea)\b|développe|crée|(?:создай|создать|разработай|собери|сделай|реализуй|напиши)|(?:أنشئ|ابنِ|طوّر))/iu;
const project = /full[\s-]*stack|фул[л]?[\s-]*ст[еэ]к|полноценн.{0,30}(?:приложени|сайт|проект)|(?:фронтенд|frontend).{0,55}(?:бэкенд|backend)|(?:front.end|back.end).{0,35}(?:back.end|front.end)|متكامل.{0,14}(?:تطبيق|موقع)|(?:تطبيق|موقع).{0,14}متكامل/iu;
const operational = /(?:open|click|fill|inspect|navigate|monitor|run|execute|abre|ejecuta|ouvre|exécute|открой|нажми|запусти|выполни|отслеживай|افتح|نفذ).{0,60}(?:chromium|browser|terminal|bash|браузер|терминал|navigateur|navegador|المتصفح|الطرفية)|(?:в браузере|in (?:the )?browser).{0,45}(?:открой|нажми|click|open)/iu;
const informational = /^(?:what|why|how|explain|compare|что|как|почему|объясни|сравни|qué|cómo|explica|pourquoi|comment|explique|ما هو|كيف|اشرح)\s/iu;

export function explicitlyRequestsTab(s: string): boolean {
  const cmd=explicit.exec(s.trim());
  return !!cmd && tabName.some(([,pattern])=>pattern.test(s.trim().slice(cmd[0].length).trim().replace(/[.!?؟]+$/u,"").trim().replace(/^[«“"']|[»”"']$/gu,"")));
}

export function recommendedTabFor(origin: OriginTab, currentUserText: string): RecommendedTab | null {
  if (!currentUserText || currentUserText.length > 12_000) return null;
  const text = currentUserText.trim().replace(/[.!?؟]+$/u, "").trim();
  if (declinesTabRecommendations(text)) return null;
  const command = explicit.exec(text);
  if (command) {
    const name = text.slice(command[0].length).trim().replace(/^(?:[«“"'])|(?:[»”"'])$/gu,"");
    const direct = tabName.find(([,pattern]) => pattern.test(name))?.[0];
    if (direct) return direct !== origin ? direct : null;
  }
  if (informational.test(text) || /(?:don't|don’t|do not|never|no)\s+(?:build|create|run|execute|open)|не\s+(?:собирай|создавай|делай|запускай|выполняй)/iu.test(text)) return null;
  if (origin !== "engine" && build.test(text) && project.test(text)) return "engine";
  if (origin === "chat" && operational.test(text)) return "assistant";
  return null;
}

export function recommendationTool(target: RecommendedTab) {
  return { type: "function" as const, function: {
    name: "suggest_tab_transition",
    description: `Offer an optional button for the ${target} workspace: it is better suited to this request, or the user explicitly asked to open it. Offer at most once; keep helping in the current workspace where possible. This only displays a suggestion: it cannot navigate, transfer files, send a prompt or finish the task.`,
    parameters: { type:"object", properties:{target_tab:{type:"string",enum:[target]}},required:["target_tab"],additionalProperties:false },
  }};
}

export function acceptRecommendation(expected: RecommendedTab | null, called: unknown, alreadyShown:boolean): TabRecommendation | null {
  return !alreadyShown && expected && called === expected ? {targetTab:expected} : null;
}
