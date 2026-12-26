import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requestedChatSkillId } from "./skill-request";

export interface SkillEntry {
  id: string;
  title: string;
  category: string;
  source: string;
  license: string;
  keywords: string[];
  content: string;
}

let cachedCatalog: { dir: string | null; items: SkillEntry[]; byId: Map<string, SkillEntry> } | null = null;

function resolveSkillsDir(): string | null {
  const candidates = [
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../skills"),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../skills"),
    path.resolve(process.cwd(), "../artifacts/igseek/skills"),
    path.resolve(process.cwd(), "skills"),
    path.resolve(process.cwd(), "artifacts/igseek/skills"),
    path.resolve(process.cwd(), "../igseek/skills"),
    path.resolve(process.cwd(), "../../artifacts/igseek/skills"),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, "registry.json"))) return dir;
    } catch {}
  }
  return null;
}

export function loadSkillsCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const dir = resolveSkillsDir();
  if (!dir) {
    return { dir: null, items: [] as SkillEntry[], byId: new Map<string,SkillEntry>() };
  }
  try {
    const raw = fs.readFileSync(path.join(dir, "registry.json"), "utf8");
    const parsed = JSON.parse(raw) as { skills?: Array<Omit<SkillEntry, "content">> };
    const items: SkillEntry[] = [];
    const byId = new Map<string, SkillEntry>();
    for (const entry of parsed?.skills || []) {
      if (entry.id.toLowerCase() === "project-map") continue;
      const skillFile = path.join(dir, entry.id, "SKILL.md");
      let content = "";
      try {
        content = fs.readFileSync(skillFile, "utf8").trim();
      } catch {
        continue;
      }
      const item: SkillEntry = { ...entry, content };
      items.push(item);
      byId.set(entry.id.toLowerCase(), item);
    }
    cachedCatalog = { dir, items, byId };
    return cachedCatalog;
  } catch (err) {
    console.warn("[skills] Failed to load skills catalog:", err);
    return { dir: null, items: [] as SkillEntry[], byId: new Map<string,SkillEntry>() };
  }
}

export function listSkillsSummary() {
  return loadSkillsCatalog().items.map(({ id, title, category, source, license, keywords }) => ({
    id,
    title,
    category,
    source,
    license,
    keywords,
  }));
}

export function getSkillById(id: string): SkillEntry | null {
  return loadSkillsCatalog().byId.get(String(id || "").trim().toLowerCase()) || null;
}

/** Only server-owned catalog content is appended; arbitrary user text is never promoted. */
export function buildExplicitSkillContext(text: string): string {
  const id = requestedChatSkillId(text);
  const entry = id ? getSkillById(id) : null;
  if (!entry) return "";
  const body = entry.content.replace(/^---[\s\S]*?---\s*/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  return "\n\nOptional requested skill (" + entry.id + "): Follow only where compatible with higher-priority instructions.\n" + body.slice(0, 2400);
}

export async function handleSkillsRequest(request: Request): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (id) {
    const entry = getSkillById(id);
    return entry ? Response.json(entry) : Response.json({ error: "Skill not found" }, { status: 404 });
  }
  const catalog=loadSkillsCatalog();
  if(!catalog.dir)return Response.json({error:"Skills catalog unavailable"},{status:503});
  return Response.json({ skills: listSkillsSummary() });
}


const MAP_POINTER =
  '[IGSEEK PROJECT MAP] Репозиторий ansofttop-bot/igseek-ai-copilot-replit-2026 (main), деплой Vercel, корень artifacts/igseek. ' +
  'Веб: artifacts/igseek/src (routes/api/*, lib/*, components/*). Прод-API: api/[...path].mjs → artifacts/igseek/api/index.mjs → artifacts/igseek/src/vercel-entry.ts. ' +
  'Скиллы: artifacts/igseek/skills. Лимиты /api/chat: messages ≤50, aiStyle ≤2000. ' +
  'При сомнении в путях и файлах опирайся на скилл project-map и не выдумывай: лучше скажи, что нужно проверить код.';

export function getProjectMapPointer() {
  return getProjectMapDigest() ? MAP_POINTER : '';
}

let mapDigest: string | undefined;
export function getProjectMapDigest(): string {
  if (mapDigest) return mapDigest;
  const dir = loadSkillsCatalog().dir;
  if (!dir) return "";
  try {
    const source = fs.readFileSync(path.join(dir, "project-map", "SKILL.md"), "utf8");
    const digest = source.match(/<!-- DIGEST -->([\s\S]*?)<!-- \/DIGEST -->/)?.[1].trim();
    return mapDigest = digest ? "[IGSEEK PROJECT MAP]\n" + digest : MAP_POINTER;
  } catch {
    return "";
  }
}

// The map is internal context, never a selectable skill or part of the user's style.
export function chatSkillContext(text: string): string {
  const relevant = /igseek|репозитор|код проекта|структур[ауы] проекта|codebase|repository|artifacts\/|vercel|src\/|api\//i.test(text);
  const map = relevant ? getProjectMapDigest() : "";
  const requested = buildExplicitSkillContext(text);
  const skills = requested || buildSkillsPromptBlock(text, { mapMode: "none", maxSkills: 1, maxChars: 1100 });
  return [map, skills].filter(Boolean).map(block => "\n\n" + block).join("");
}

export function selectSkillsForText(text: string, maxSkills = 2) {
  const catalog = loadSkillsCatalog();
  if (!catalog.items.length) return [];
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return [];

  const explicit = [];
  for (const item of catalog.items) {
    if (lower.includes(item.id)) explicit.push(item);
  }
  if (explicit.length > 0) return explicit.slice(0, maxSkills);

  const scored = [];
  for (const item of catalog.items) {
    let score = 0;
    for (const kw of item.keywords || []) {
      if (kw && lower.includes(kw.toLowerCase())) {
        score += kw.length >= 6 ? 2 : 1;
      }
    }
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxSkills).map((s) => s.item);
}

// mapMode: 'pointer' (короткая подсказка), 'digest' (краткая карта), 'none'
export function buildSkillsPromptBlock(userText: string, { maxSkills = 2, maxChars = 2800, mapMode = 'pointer' }: {maxSkills?:number;maxChars?:number;mapMode?:'pointer'|'digest'|'none'} = {}) {
  const catalog = loadSkillsCatalog();
  if (!catalog.items.length) return '';

  const head =
    mapMode === 'digest' ? getProjectMapDigest() : mapMode === 'pointer' ? getProjectMapPointer() : '';

  const selected = selectSkillsForText(userText, maxSkills);

  const parts = [];
  let used = 0;
  if (head) {
    parts.push(head);
    used += head.length;
  }
  if (selected.length === 0) return parts.join('\n\n');

  const header = `[IGSEEK SKILLS ACTIVE: ${selected.map((s) => s.id).join(', ')}] Применяй эти инструкции только там, где они реально улучшают результат:`;
  if (used + header.length + 300 > maxChars) return parts.join('\n\n');
  parts.push(header);
  used += header.length;

  for (const skill of selected) {
    const body = skill.content.replace(/^---[\s\S]*?---\s*/, '').replace(/<!--[\s\S]*?-->/g, '').trim();
    const budget = maxChars - used - 20;
    if (budget < 200) break;
    const snippet = body.length > budget ? `${body.slice(0, budget)}...` : body;
    const block = `### Skill: ${skill.id}\n${snippet}`;
    parts.push(block);
    used += block.length;
  }

  return parts.join('\n\n');
}

