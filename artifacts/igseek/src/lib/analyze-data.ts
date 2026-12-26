// Bounded deterministic statistical microtool. Inputs are supplied observations,
// never retrieved data or executable expressions. No filesystem/network effects.
type Row = { label: string; previous?: number|null; current?: number|null; x?:number|null; y?:number|null };
const maxRows=80, maxValue=1e15;
const fields=["label","previous","current","x","y"];
const metrics=["growth","mean_growth","aggregate_growth","cagr","pearson"] as const;
type Metric=typeof metrics[number];
const numberOrNull={type:["number","null"],minimum:-maxValue,maximum:maxValue};
export const ANALYZE_DATA_TOOL = {
  type:"function" as const,
  function:{name:"analyze_data", description:"Statistical microtool for verified numeric observations (e.g. country/year data). Compute per-row percent growth, unweighted mean of valid growth rates, aggregate growth across matched rows, CAGR over an explicit number of years, and Pearson correlation for aligned x/y observations. Supply only observed values; use null for missing. It does not retrieve sources or validate input provenance. Interpret missing/undefined results honestly; do not invent values.",parameters:{type:"object",additionalProperties:false,properties:{rows:{type:"array",minItems:1,maxItems:maxRows,items:{type:"object",additionalProperties:false,properties:{label:{type:"string",maxLength:100},previous:numberOrNull,current:numberOrNull,x:numberOrNull,y:numberOrNull},required:["label"]}},metrics:{type:"array",minItems:1,maxItems:metrics.length,uniqueItems:true,items:{type:"string",enum:[...metrics]}},periods:{type:"integer",minimum:1,maximum:100,description:"Required for CAGR; number of complete equal periods."}},required:["rows","metrics"]}}
};
const finite=(v:unknown):v is number => typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=maxValue;
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const rounded=(v:number)=>Number.isFinite(v)?Number(v.toPrecision(12)):null;
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
const paired=(r:Row):r is Row & {previous:number;current:number} => finite(r.previous)&&finite(r.current)&&r.previous>=0&&r.current>=0;
const validGrowth=(r:Row):r is Row & {previous:number;current:number} => paired(r)&&r.previous>0;
export function runAnalyzeData(raw:unknown) {
  const fail=(error:string)=>({ok:false as const,error});
  if(!record(raw)||Object.keys(raw).some(k=>!["rows","metrics","periods"].includes(k)))return fail("Expected a supported data analysis request.");
  if(!Array.isArray(raw.rows)||!raw.rows.length||raw.rows.length>maxRows||!Array.isArray(raw.metrics)||!raw.metrics.length||raw.metrics.length>metrics.length||new Set(raw.metrics).size!==raw.metrics.length||raw.metrics.some(m=>!metrics.includes(m as Metric)))return fail("Provide 1–80 rows and unique supported metrics.");
  const requested=new Set<Metric>(raw.metrics as Metric[]);
  const periods=raw.periods;
  if((periods!==undefined||requested.has("cagr"))&&(!Number.isInteger(periods)||Number(periods)<1||Number(periods)>100))return fail("CAGR requires 1–100 complete periods.");
  const rows:Row[]=[],labels=new Set<string>();
  for(const item of raw.rows){
    if(!record(item)||Object.keys(item).some(k=>!fields.includes(k))||typeof item.label!=="string"||!item.label.trim()||item.label.length>100||/[\u0000-\u001f\u007f]/.test(item.label)||labels.has(item.label.trim().toLowerCase()))return fail("Each row requires a unique, bounded label.");
    for(const key of fields.slice(1))if(item[key]!==undefined&&item[key]!==null&&!finite(item[key]))return fail("Observations must be finite numeric values or null; no expressions.");
    labels.add(item.label.trim().toLowerCase());rows.push(item as Row);
  }
  const eligible=rows.filter(validGrowth), matched=rows.filter(paired);
  const growth=(r:Row)=>validGrowth(r)?rounded(100*(r.current-r.previous)/r.previous):null;
  // Valid zero-current results are -100%; zero denominators are undefined.
  const result:Record<string,unknown>={ok:true,observation_count:rows.length,provenance_verified:false};
  if(requested.has("growth")||requested.has("cagr"))result.rows=rows.map(r=>({label:r.label,...(requested.has("growth")?{growth_percent:growth(r)}:{}),...(requested.has("cagr")?{cagr_percent:validGrowth(r)?rounded(100*(Math.pow(r.current/r.previous,1/Number(periods))-1)):null}:{})}));
  if(requested.has("mean_growth"))result.mean_growth={percent:eligible.length?rounded(sum(eligible.map(r=>100*(r.current-r.previous)/r.previous))/eligible.length):null,count:eligible.length,excluded:rows.length-eligible.length,weighting:"unweighted"};
  if(requested.has("aggregate_growth")){
    const previous=sum(matched.map(r=>r.previous)),current=sum(matched.map(r=>r.current));
    result.aggregate_growth={percent:matched.length&&previous>0?rounded(100*(current-previous)/previous):null,previous_total:rounded(previous),current_total:rounded(current),count:matched.length,excluded:rows.length-matched.length,weighting:"matched totals (including new observations with zero previous)"};
  }
  if(requested.has("pearson")){
    const pairs=rows.filter((r):r is Row&{x:number;y:number}=>finite(r.x)&&finite(r.y));
    const n=pairs.length;let coefficient:number|null=null, reason:string|null="At least three complete pairs are required.";
    if(n>=3){const mx=sum(pairs.map(r=>r.x))/n,my=sum(pairs.map(r=>r.y))/n;
      const xx=sum(pairs.map(r=>(r.x-mx)**2)), yy=sum(pairs.map(r=>(r.y-my)**2)),xy=sum(pairs.map(r=>(r.x-mx)*(r.y-my)));
      reason="Both series must vary.";
      if(xx>0&&yy>0){coefficient=rounded(Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))));reason=coefficient===null?"Numerical result is not finite.":null;}
    }
    result.pearson={coefficient,count:n,excluded:rows.length-n,reason,interpretation:"Correlation is not evidence of causation."};
  }
  return result;
}
