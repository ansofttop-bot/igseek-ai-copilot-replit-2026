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

const MAP_POINTER =
  '[IGSEEK PROJECT MAP] Репозиторий ansofttop-bot/igseek-ai-copilot-replit-2026 (main), деплой Vercel, корень artifacts/igseek. ' +
  'Веб: artifacts/igseek/src (routes/api/*, lib/*, components/*). Прод-API: api/[...path].mjs → artifacts/igseek/api/index.mjs → artifacts/api-server/src/imported/_handlers.mjs (бандл 2,4 МБ). ' +
  'Скиллы: artifacts/igseek/skills. Лимиты /api/chat: messages ≤50, aiStyle ≤2000. ' +
  'При сомнении в путях и файлах опирайся на скилл project-map и не выдумывай: лучше скажи, что нужно проверить код.';

export function getProjectMapPointer() {
  return getSkillById('project-map') ? MAP_POINTER : '';
}

export function getProjectMapDigest() {
  const skill = getSkillById('project-map');
  if (!skill) return '';
  const m = skill.content.match(/<!-- DIGEST -->([\s\S]*?)<!-- \/DIGEST -->/);
  return m ? `[IGSEEK PROJECT MAP]\n${m[1].trim()}` : MAP_POINTER;
}

export function selectSkillsForText(text, maxSkills = 2) {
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
export function buildSkillsPromptBlock(userText, { maxSkills = 2, maxChars = 2800, mapMode = 'pointer' } = {}) {
  const catalog = loadSkillsCatalog();
  if (!catalog.items.length) return '';

  const head =
    mapMode === 'digest' ? getProjectMapDigest() : mapMode === 'pointer' ? getProjectMapPointer() : '';

  let selected = selectSkillsForText(userText, maxSkills);
  if (mapMode === 'digest') selected = selected.filter((s) => s.id !== 'project-map');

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
