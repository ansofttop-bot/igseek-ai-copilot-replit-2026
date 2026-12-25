/** Deterministic local CSV evidence. No model claims, network, storage or UI imports. */
export const limits = Object.freeze({bytes: 65536, rows: 1000, columns: 32, integer: 1e9});
type Pair = readonly [id:string, contribution:number];
type Spec = Readonly<{group:string; threshold:number}>;
type Claim<T> = Readonly<{known:true;value:T;support:readonly Pair[]}|{known:false;reason:string}>;
type Claims = Readonly<{sum:Claim<number>;count:Claim<number>;threshold:Claim<boolean>}>;
type Known<T> = Extract<Claim<T>,{known:true}>;
export type Origin = Readonly<{version:1;spec:Spec;claims:Readonly<{sum:Known<number>;count:Known<number>;threshold:Known<boolean>}>}>;
type Change = Readonly<{id:string;before:number|null;after:number|null}>;
type Result<T> = Readonly<{status:'unknown';before:T;reason:string}|{status:'same'|'changed';before:T;after:T;changed:readonly Change[];support:readonly string[]}>;
export type Comparison = Readonly<{sum:Result<number>;count:Result<number>;threshold:Result<boolean>}>;
export type ConclusionComparison = Comparison;
const norm = (s:string) => s.trim().normalize('NFC');
const unsafe = /[\p{Cc}\p{Cf}]/u;
const bi = (en:boolean,english:string,russian:string) => en?english:russian;
const fail = (message:string):never => {throw Error(message);};
function parse(text:string,en:boolean) {
  if(typeof text!=='string'||text.length>limits.bytes||new TextEncoder().encode(text).length>limits.bytes)fail(bi(en,'CSV must not exceed 64 KiB.','CSV должен быть не больше 64 КиБ.'));
  text=text.replace(/^\uFEFF/,'');
  if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFD]/.test(text))fail(bi(en,'Invalid CSV text. Use UTF-8.','Некорректный текст CSV. Используйте UTF-8.'));
  const rows:string[][]=[]; let row:string[]=[], s='', state=0,touched=false;
  const field=()=>{row.push(s);if(row.length>limits.columns)fail(bi(en,'Too many columns.','Слишком много столбцов.'));s='';state=0;};
  const end=()=>{if(touched){field();rows.push(row);if(rows.length>1+limits.rows)fail(bi(en,'More than 1000 data rows.','Больше 1000 строк данных.'));}row=[];s='';state=0;touched=false;};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(state===2){if(c==='"'){if(text[i+1]==='"'){s+='"';i++;}else state=3;}else s+=c;continue;}
    if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;end();continue;}
    touched=true;
    if(c===','){field();continue;}
    if(c==='"'&&state===0){state=2;continue;}
    if(c==='"'||state===3)fail(bi(en,'Invalid CSV quoting.','Неверные кавычки в CSV.'));
    state=1;s+=c;
  }
  if(state===2)fail(bi(en,'Unclosed quote in CSV.','Незакрытые кавычки в CSV.'));
  end();
  if(!rows.length)fail(bi(en,'CSV has no header.','Нет заголовка CSV.'));
  const header=rows.shift()!.map(norm);
  if(header.some(h=>!h||unsafe.test(h))||new Set(header).size!==header.length)fail(bi(en,'Blank, duplicate or invalid column names.','Заголовки столбцов пустые, повторяются или недопустимы.'));
  if(rows.some(r=>r.length!==header.length))fail(bi(en,'Rows have inconsistent widths.','Строки разной длины.'));
  return {header,rows};
}
function integer(s:string):number|null{
  if(typeof s!=='string'||!/^\d{1,10}$/.test(s.trim()))return null;
  const n=Number(s.trim());return n<=limits.integer?n:null;
}
function rules(group:string,threshold:string|number,en:boolean):Spec{
  const clean=typeof group==='string'?norm(group):'';
  const target=integer(String(threshold));
  if(!clean||clean.length>80||unsafe.test(clean)||target===null)return fail(bi(en,'Enter a group and an integer threshold from 0 to 1,000,000,000.','Укажите группу и целый порог от 0 до 1 000 000 000.'));
  return Object.freeze({group:clean,threshold:target});
}
function deepFreeze<T>(v:T):T{
  if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const p of Object.values(v))deepFreeze(p);Object.freeze(v);}return v;
}
const known=<T>(value:T,support:readonly Pair[]):Known<T>=>({known:true,value,support});
const unknown=(reason:string)=>({known:false as const,reason});
const allUnknown=(reason:string):Claims=>deepFreeze({sum:unknown(reason),count:unknown(reason),threshold:unknown(reason)});
function evaluate(csv:string,spec:Spec,en:boolean):Claims{
  const {header,rows}=parse(csv,en);
  const id=header.indexOf('id'),g=header.indexOf('group'),q=header.indexOf('qty');
  if(id===-1||g===-1){const name=id===-1?'id':'group';return allUnknown(bi(en,'Missing '+name+' column.','Нет столбца '+name+'.'));}
  const seen=new Set<string>(),ids:Pair[]=[],qty:Pair[]=[];
  let blank=0,invalid=0;
  for(const row of rows){
    const key=norm(row[id]),group=norm(row[g]);
    if(!key||key.length>80||unsafe.test(key))return allUnknown(bi(en,'Blank or invalid id. Rows cannot be matched.','Пустой или недопустимый id. Сверка строк невозможна.'));
    if(seen.has(key))return allUnknown(bi(en,'Duplicate id. Rows cannot be matched.','Повторяющийся id. Сверка строк невозможна.'));
    seen.add(key);
    if(!group||unsafe.test(group))return allUnknown(bi(en,'A row has a blank or invalid group. Membership cannot be verified.','У строки пустая или недопустимая группа. Нельзя проверить принадлежность.'));
    if(group!==spec.group)continue;
    ids.push([key,1]);
    if(q!==-1){
      if(!row[q].trim()){blank++;continue;}
      const n=integer(row[q]);if(n===null)invalid++;else qty.push([key,n]);
    }
  }
  const byId=(a:Pair,b:Pair)=>a[0]<b[0]?-1:a[0]>b[0]?1:0;ids.sort(byId);qty.sort(byId);
  const missing=q===-1?bi(en,'Missing qty column.','Нет столбца qty.'):[blank?bi(en,`Blank qty in ${blank} matching rows.`,`Пустых qty в выбранных строках: ${blank}.`):'',invalid?bi(en,`Invalid qty in ${invalid} matching rows.`,`Недопустимых qty в выбранных строках: ${invalid}.`):''].filter(Boolean).join(' ');
  const sum=qty.reduce((n,r)=>n+r[1],0);
  return deepFreeze({sum:missing?unknown(missing):known(sum,qty),count:known(ids.length,ids),threshold:missing?unknown(missing):known(sum>=spec.threshold,qty)});
}
export function start(csv:string,group:string,threshold:string|number,en=false):Origin{
  const spec=rules(group,threshold,en),claims=evaluate(csv,spec,en);
  for(const c of Object.values(claims))if(!c.known)fail(bi(en,'Choose an initially verifiable source: ','Сначала нужен проверяемый исходник: ')+c.reason);
  // These checks give TypeScript the same proof as the runtime validation.
  if(!claims.sum.known||!claims.count.known||!claims.threshold.known)throw Error('Invalid baseline claims');
  return deepFreeze({version:1,spec,claims:{sum:claims.sum,count:claims.count,threshold:claims.threshold}});
}
function delta<T>(before:Known<T>,after:Claim<T>):Result<T>{
  if(!after.known)return {status:'unknown',before:before.value,reason:after.reason};
  const old=new Map(before.support),now=new Map(after.support);
  const changed=[...new Set([...old.keys(),...now.keys()])].sort()
    .filter(id=>old.get(id)!==now.get(id))
    .map(id=>({id,before:old.get(id)??null,after:now.get(id)??null}));
  return {status:after.value===before.value?'same':'changed',before:before.value,after:after.value,changed,support:after.support.map(([id])=>id)};
}
export function compare(origin:Origin,csv:string,en=false):Comparison{
  const next=evaluate(csv,origin.spec,en);
  return deepFreeze({sum:delta(origin.claims.sum,next.sum),count:delta(origin.claims.count,next.count),threshold:delta(origin.claims.threshold,next.threshold)});
}
