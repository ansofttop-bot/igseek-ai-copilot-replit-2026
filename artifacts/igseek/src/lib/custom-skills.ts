export interface CustomSkill {
  id: string;
  title: string;
  category: string;
  description: string;
  instructions: string;
  keywords: string[];
  alwaysOn: boolean;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = "igseek:custom_skills_v1";

export function slugifySkillId(raw: string): string {
  const clean = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return clean || `skill-${Date.now().toString(36)}`;
}

function notifySkillsChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("igseek:custom-skills-changed"));
}

export function loadCustomSkills(): CustomSkill[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is CustomSkill =>
        Boolean(s) &&
        typeof s.id === "string" &&
        typeof s.title === "string" &&
        typeof s.instructions === "string",
    );
  } catch {
    return [];
  }
}

export function saveCustomSkills(skills: CustomSkill[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(skills.slice(0, 60)));
    notifySkillsChanged();
  } catch {}
}

export function upsertCustomSkill(
  input: Omit<CustomSkill, "createdAt" | "updatedAt"> & { createdAt?: string },
): CustomSkill {
  const now = new Date().toISOString();
  const list = loadCustomSkills();
  const id = slugifySkillId(input.id || input.title);
  const existingIdx = list.findIndex((s) => s.id === id);
  const next: CustomSkill = {
    id,
    title: input.title.trim() || id,
    category: input.category.trim() || "Custom",
    description: input.description.trim(),
    instructions: input.instructions.trim().slice(0, 4000),
    keywords: input.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 12),
    alwaysOn: Boolean(input.alwaysOn),
    createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : input.createdAt || now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    list[existingIdx] = next;
  } else {
    list.unshift(next);
  }
  saveCustomSkills(list);
  return next;
}

export function deleteCustomSkill(id: string): void {
  const list = loadCustomSkills().filter((s) => s.id !== id);
  saveCustomSkills(list);
}

export function toggleCustomSkillAlwaysOn(id: string): void {
  const list = loadCustomSkills().map((s) =>
    s.id === id ? { ...s, alwaysOn: !s.alwaysOn, updatedAt: new Date().toISOString() } : s,
  );
  saveCustomSkills(list);
}

/**
 * Builds an instruction block for active custom skills:
 * - Any custom skill explicitly referenced via `[IGseek skill: <id>]` in the user message
 * - Any custom skill marked `alwaysOn: true`
 */
export function buildCustomSkillsPromptForMessage(messageText: string): string {
  const all = loadCustomSkills();
  if (!all.length) return "";
  const match = messageText.match(/\[IGseek skill:\s*([a-z0-9-]{1,64})\]/i);
  const requestedId = match?.[1]?.toLowerCase() || null;
  const active = all.filter((s) => s.alwaysOn || (requestedId && s.id.toLowerCase() === requestedId));
  if (!active.length) return "";
  return active
    .slice(0, 5)
    .map(
      (s) =>
        `[User Custom Skill: ${s.title} (${s.id})]\n${s.description ? `Summary: ${s.description}\n` : ""}Instructions:\n${s.instructions}`,
    )
    .join("\n\n")
    .slice(0, 5800);
}
