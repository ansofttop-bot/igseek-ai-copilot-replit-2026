import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveSkillsDir() {
  const candidates = [
    path.resolve(__dirname, '../skills'),
    path.resolve(process.cwd(), 'artifacts/igseek/skills'),
    path.resolve(process.cwd(), 'skills'),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(path.join(dir, 'registry.json'))) return dir;
    } catch {
      // try next
    }
  }
  return null;
}

let cachedCatalog = null;

export function loadSkillsCatalog() {
  if (cachedCatalog) return cachedCatalog;
  const dir = resolveSkillsDir();
  if (!dir) {
    cachedCatalog = { dir: null, items: [], byId: new Map() };
    return cachedCatalog;
  }
  try {
    const raw = fs.readFileSync(path.join(dir, 'registry.json'), 'utf8');
    const parsed = JSON.parse(raw);
    const items = [];
    const byId = new Map();
    for (const entry of parsed?.skills || []) {
      const skillFile = path.join(dir, entry.id, 'SKILL.md');
      let content = '';
      try {
        content = fs.readFileSync(skillFile, 'utf8').trim();
      } catch {
        continue;
      }
      const item = { ...entry, content };
      items.push(item);
      byId.set(entry.id, item);
    }
    cachedCatalog = { dir, items, byId };
    return cachedCatalog;
  } catch (err) {
    console.error('[skills] Failed to load skills catalog:', err?.message || err);
    cachedCatalog = { dir, items: [], byId: new Map() };
    return cachedCatalog;
  }
}

export function getSkillById(id) {
  const catalog = loadSkillsCatalog();
  return catalog.byId.get(String(id || '').trim().toLowerCase()) || null;
}

export function listSkillsSummary() {
  const catalog = loadSkillsCatalog();
  return catalog.items.map(({ id, title, category, source, license, keywords }) => ({
    id,
    title,
    category,
    source,
    license,
    keywords,
  }));
}

export function selectSkillsForText(text, maxSkills = 2) {
  const catalog = loadSkillsCatalog();
  if (!catalog.items.length) return [];
  const lower = String(text || '').toLowerCase();
  if (!lower.trim()) return [];

  // 1. Explicit mention of skill id (e.g. "используй скилл frontend-design")
  const explicit = [];
  for (const item of catalog.items) {
    if (lower.includes(item.id)) explicit.push(item);
  }
  if (explicit.length > 0) return explicit.slice(0, maxSkills);

  // 2. Keyword relevance scoring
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

export function buildSkillsPromptBlock(userText, { maxSkills = 2, maxChars = 2800 } = {}) {
  const catalog = loadSkillsCatalog();
  if (!catalog.items.length) return '';

  const selected = selectSkillsForText(userText, maxSkills);
  const availableIds = catalog.items.map((i) => i.id).join(', ');
  if (selected.length === 0) {
    return `[IGSEEK SKILLS]: Доступны внутренние скиллы (${availableIds}). Если задача не требует спец-скилла, отвечай максимально чётко и без воды.`;
  }

  const chunks = [
    `[IGSEEK SKILLS ACTIVE: ${selected.map((s) => s.id).join(', ')}] (всего в библиотеке: ${availableIds}). Применяй эти инструкции только в той части, где они реально улучшают результат:`,
  ];
  let used = chunks[0].length;

  for (const skill of selected) {
    const body = skill.content.replace(/^---[\s\S]*?---\s*/, '').trim();
    const budget = Math.max(300, maxChars - used - 40);
    const snippet = body.length > budget ? `${body.slice(0, budget)}...` : body;
    const block = `\n### Skill: ${skill.id}\n${snippet}`;
    if (used + block.length > maxChars + 200) break;
    chunks.push(block);
    used += block.length;
  }

  return chunks.join('\n');
}
