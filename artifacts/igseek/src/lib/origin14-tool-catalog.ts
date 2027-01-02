// Display-only: selecting a menu item prefills the current composer, never grants or runs a tool.
export const ORIGIN14_CHAT_TOOLS = [
  {name:"get_my_profile", command:"/profile", sample:"/profile", ru:"Мой профиль", en:"My profile"},
  {name:"search_and_read_memory", command:"/memory", sample:"/memory ", ru:"Найти в моей памяти", en:"Search my saved memory"},
  {name:"search_and_read_library", command:"/library", sample:"/library ", ru:"Прочитать мой текстовый файл", en:"Read my text file"},
  {name:"convert_units", command:"/convert", sample:"/convert 72 km/h to m/s", ru:"Перевести единицы", en:"Convert units"},
  {name:"analyze_data", command:"/analyze", sample:'/analyze {"rows":[{"label":"A","previous":10,"current":12}],"metrics":["growth"]}', ru:"Анализ чисел", en:"Analyze numbers"},
  {name:"optimize_schedule", command:"/schedule", sample:'/schedule {"jobs":[{"id":"A","duration":2,"due":3},{"id":"B","duration":1,"due":1}]}', ru:"Рассчитать расписание", en:"Calculate a schedule"},
] as const;
export type OriginChatTool = typeof ORIGIN14_CHAT_TOOLS[number]["name"];
export type OriginToolBadge = {name:OriginChatTool;ok:boolean};
export function verifiedOriginToolBadge(raw:unknown):OriginToolBadge|null {
  if(!raw||typeof raw!=="object")return null;
  const d=raw as Record<string,unknown>,t=ORIGIN14_CHAT_TOOLS.find(t=>t.name===d.name);
  return t && typeof d.ok==="boolean" ? {name:t.name,ok:d.ok} : null;
}
