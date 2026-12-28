// IGseek Twin: deliberately client-only. Input never becomes a prompt or an attachment.
// The generated CSV contains only synthetic, allowlisted columns/values.
export const TWIN_MAX_BYTES = 1024 * 1024;
const MAX_ROWS = 5000, MAX_COLS = 64, MAX_CELLS = 100000;
export type TwinTable = { headers: string[]; rows: string[][] };
export type TwinRule =
  | { kind: "duplicate"; key: number }
  | { kind: "overlap"; resource: number; start: number; end: number; day?: number }
  | { kind: "total"; quantity: number; price: number; total: number };

export function isTwinRequest(input: string): boolean {
  const s = input.trim().toLowerCase();
  if (s.length > 2000) return false;
  return /^(?:(?:igseek\s+)?twin|\/twin)[.!?:\s]*$/.test(s) ||
    /(?:\bigseek\s+twin\b|(?:^|\s)\/twin(?:\s|$)|(?:включи|открой|запусти|используй|режим|open|launch|use)\s+(?:igseek\s+)?twin\b)/i.test(s) ||
    /(?:двойник[а-я]*\s+(?:мо[её]го\s+|этого\s+)?(?:файл|таблиц|csv)|(?:обезличенн|обезличённ|синтетическ)[а-я]*\s+(?:копи|пример|двойник|репрод)[а-я]*.{0,30}(?:csv|файл|таблиц)|(?:synthetic|anonymi[sz]ed)\s+(?:csv|reproducer)|file twin\b)/i.test(s);
}

export class TwinError extends Error {
  constructor(public readonly code: "format" | "limits" | "columns" | "unsupported" | "clean" | "verification") { super(code); }
}

function detectDelimiter(s: string): string {
  const count = new Map<string, number>([[",", 0], [";", 0], ["\t", 0]]);
  let quoted = false;
  for (let i=0; i<s.length; i++) {
    const c=s[i];
    if (c === '"') {
      if (quoted && s[i+1] === '"') i++; else quoted=!quoted;
    } else if (!quoted) {
      if (c === "\r" || c === "\n") break;
      if (count.has(c)) count.set(c, count.get(c)!+1);
    }
  }
  const best = Math.max(...count.values());
  const top = [...count.entries()].filter(([,n])=>n===best);
  if (best && top.length !== 1) throw new TwinError("format");
  return best ? top[0][0] : ",";
}
export function parseTwinCsv(source: string): TwinTable {
  if (source.length > TWIN_MAX_BYTES || new TextEncoder().encode(source).length > TWIN_MAX_BYTES) throw new TwinError("limits");
  const s=source.replace(/^\uFEFF/,"");
  if (!s || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) throw new TwinError("format");
  const sep=detectDelimiter(s), records:string[][]=[];
  let row:string[]=[], cell="", quoted=false, closed=false, started=false, totalCells=0;
  const field=()=>{ if (row.length >= MAX_COLS || ++totalCells > MAX_CELLS) throw new TwinError("limits"); row.push(cell);cell="";closed=false; };
  const line=()=>{ if (started || cell || row.length) {
    field(); if (records.length > MAX_ROWS) throw new TwinError("limits");
    if (records.length && row.length !== records[0].length) throw new TwinError("format");
    records.push(row);
  } row=[];cell="";started=false;closed=false; };
  for (let i=0; i<s.length;i++) {
    const c=s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i+1] === '"') {cell+='"'; i++;} else {quoted=false;closed=true;}
      } else cell+=c;
    } else if (c===sep) { started=true;field(); }
    else if (c==="\r" || c==="\n") {if (c==="\r" && s[i+1]==="\n") i++; line();}
    else if (closed) throw new TwinError("format");
    else if (c==='"') {if (cell) throw new TwinError("format"); quoted=true;started=true;}
    else {cell+=c;started=true;}
  }
  if (quoted) throw new TwinError("format");
  line();
  const [headers,...rows]=records;
  if (!headers?.length || !rows.length || headers.some(h=>!h.trim() || h.length>256)) throw new TwinError("format");
  return {headers,rows};
}

type Seen = {count:number; skipped:number; witness?:number[]};
function minutes(s:string): number | undefined {
  const m=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s.trim());
  return m ? Number(m[1])*60+Number(m[2]) : undefined;
}
function cents(s:string): bigint | undefined {
  const m=/^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(s.trim());
  return m ? BigInt(m[1])*100n+BigInt((m[2]||"").padEnd(2,"0")) : undefined;
}
function mismatch(row:string[], rule:Extract<TwinRule,{kind:"total"}>): -1 | 0 | 1 | undefined {
  const q=row[rule.quantity].trim(), unit=cents(row[rule.price]), actual=cents(row[rule.total]);
  if (!/^\d{1,9}$/.test(q) || unit===undefined || actual===undefined) return undefined;
  const expected=BigInt(q)*unit;
  return expected===actual ? 0 : actual<expected ? -1 : 1;
}
function inspect(table:TwinTable, rule:TwinRule):Seen {
  const cols=rule.kind==="duplicate"?[rule.key]:rule.kind==="total"?[rule.quantity,rule.price,rule.total]:
    [rule.resource,rule.start,rule.end,...(rule.day===undefined?[]:[rule.day])];
  if (cols.some(i=>!Number.isInteger(i)||i<0||i>=table.headers.length)||new Set(cols).size!==cols.length) throw new TwinError("columns");
  const result:Seen={count:0,skipped:0};
  if (rule.kind==="duplicate") {
    const seen=new Map<string,number>();
    table.rows.forEach((row,i)=>{
      const key=row[rule.key].trim();
      if (!key) {result.skipped++;return;}
      if (seen.has(key)) {result.count++;result.witness??=[seen.get(key)!,i];} else seen.set(key,i);
    });
  } else if (rule.kind==="total") {
    table.rows.forEach((row,i)=>{const dir=mismatch(row,rule);
      if (dir===undefined) result.skipped++; else if (dir) {result.count++;result.witness??=[i];}
    });
  } else {
    type Entry={i:number;start:number;end:number};
    const groups=new Map<string,Entry[]>();
    table.rows.forEach((row,i)=>{
      const resource=row[rule.resource].trim(), day=rule.day===undefined?"":row[rule.day].trim();
      const start=minutes(row[rule.start]),end=minutes(row[rule.end]);
      if (!resource || (rule.day!==undefined&&!day) || start===undefined || end===undefined || end<=start) {result.skipped++;return;}
      const key=JSON.stringify([resource,day]);let g=groups.get(key);if(!g){g=[];groups.set(key,g);}g.push({i,start,end});
    });
    for (const g of groups.values()) {
      g.sort((a,b)=>a.start-b.start||a.i-b.i);let longest:Entry|undefined;
      for(const entry of g){
        if(longest && entry.start<longest.end) {result.count++;result.witness??=[longest.i,entry.i];}
        if(!longest||entry.end>longest.end)longest=entry;
      }
    }
  }
  return result;
}

export type TwinResult={csv:string; sourceRows:number; skipped:number; before:number; after:number; twinRows:number};
export function buildTwin(table:TwinTable, rule:TwinRule):TwinResult {
  const before=inspect(table,rule);
  if (before.skipped===table.rows.length) throw new TwinError("unsupported");
  if (!before.witness) throw new TwinError("clean");
  let lines:string[][], target:TwinRule;
  if (rule.kind==="duplicate") {
    lines=[["record","key"],["sample-A","group-A"],["sample-B","group-A"]];target={kind:"duplicate",key:1};
  } else if (rule.kind==="overlap") {
    const coords=before.witness.flatMap(i=>[minutes(table.rows[i][rule.start])!,minutes(table.rows[i][rule.end])!]);
    const sorted=[...new Set(coords)].sort((a,b)=>a-b);
    // Preserve endpoint order/equality, not actual times, duration, name or date.
    const demo=coords.map(n=>"10:"+String(sorted.indexOf(n)*10).padStart(2,"0"));
    lines=[["resource","start","end"],["unit-A",demo[0],demo[1]],["unit-A",demo[2],demo[3]]];target={kind:"overlap",resource:0,start:1,end:2};
  } else {
    const dir=mismatch(table.rows[before.witness[0]],rule)!;
    lines=[["quantity","unit_price","total"],["2","5.00",dir<0?"9.00":"11.00"]];target={kind:"total",quantity:0,price:1,total:2};
  }
  const csv=lines.map(r=>r.join(",")).join("\r\n")+"\r\n";
  const twin=parseTwinCsv(csv), after=inspect(twin,target);
  if (after.count!==1 || after.skipped || !after.witness) throw new TwinError("verification");
  return {csv,sourceRows:table.rows.length,skipped:before.skipped,before:before.count,after:after.count,twinRows:twin.rows.length};
}
