// AIR checks are deliberately deterministic: no inference, telemetry, retries or persistence.
export const MAX_REVISION_QUESTION=2400, MAX_REVISION_ORIGINAL=4800, MAX_REVISION_CORRECTION=600;
export const MAX_REVISION_LITERAL=120, MAX_REVISION_WORDS=1000;
export type RevisionCriterion = {kind:"contains"|"excludes";text:string}|{kind:"maxWords";max:number};
export type RevisionCase = {question:string;original:string;correction:string;criterion:RevisionCriterion};
export function isRevisionText(value:unknown,limit:number):value is string {
  return typeof value==="string" && value.length>0 && value.length<=limit && Boolean(value.trim()) &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    !/data\s*:[\w.+-]+\/|;base64,|<!--\s*\/?IG(?:FILE|SEEK)|<\/?(?:igfile|igseek[-_:]internal|think|analysis)\b|\[\[PHOTO:|!\[[^\]\n]*\]\(/iu.test(value);
}
export function isRevisionCriterion(c:unknown):c is RevisionCriterion {
  if(typeof c!=="object" || c===null || Array.isArray(c) || Object.keys(c).length!==2) return false;
  const r=c as Partial<{kind:unknown;text:unknown;max:unknown}>;
  return (r.kind==="contains"||r.kind==="excludes")?isRevisionText(r.text,MAX_REVISION_LITERAL):
    r.kind==="maxWords" && typeof r.max==="number"&&Number.isInteger(r.max)&&r.max>=1&&r.max<=MAX_REVISION_WORDS;
}
export function evaluateRevisionCriterion(text:string,c:RevisionCriterion):{pass:boolean;wordCount:number} {
  const valid=isRevisionText(text,MAX_REVISION_ORIGINAL);
  const wordCount=valid?(text.match(/\S+/gu)?.length??0):0;
  if(!valid||!isRevisionCriterion(c))return {pass:false,wordCount};
  if(c.kind==="maxWords")return {pass:wordCount<=c.max,wordCount};
  const found=text.normalize("NFC").includes(c.text.normalize("NFC"));
  return {pass:c.kind==="contains"?found:!found,wordCount};
}
