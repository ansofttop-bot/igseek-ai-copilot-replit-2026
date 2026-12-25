// The scene is data, never HTML, JS, CSS or an arbitrary SVG document.
// Both the server and renderer validate it independently.
import { z } from "zod";
export const VECTOR_ANIMATION_LANGUAGE = "vector-animation";
const n = z.number().finite().min(-10000).max(10000);
const pos = z.number().finite().min(0).max(4000);
const short = z.string().trim().min(1).max(160);
const color = z.string().regex(/^(?:#[a-f0-9]{3}|#[a-f0-9]{6}|#[a-f0-9]{8}|none|transparent|black|white|red|green|blue|gray|grey|yellow|orange|purple|pink|brown|cyan|navy|teal|gold|silver)$/i);
const pathData = z.string().min(1).max(5000).regex(/^[MmZzLlHhVvCcSsQqTtAaEe0-9.,+\-\s]+$/);
const points = z.string().min(1).max(3000).regex(/^[0-9.,+\-eE\s]+$/);
const attrs = {
  x:n.optional(),y:n.optional(),x1:n.optional(),y1:n.optional(),x2:n.optional(),y2:n.optional(),
  cx:n.optional(),cy:n.optional(),r:pos.optional(),rx:pos.optional(),ry:pos.optional(),width:pos.optional(),height:pos.optional(),
  fill:color.optional(),stroke:color.optional(),strokeWidth:z.number().min(0).max(100).optional(),
  opacity:z.number().min(0).max(1).optional(),tx:n.optional(),ty:n.optional(),rotate:n.optional(),
  scale:z.number().min(0).max(20).optional(),pivotX:n.optional(),pivotY:n.optional(),
  fontSize:z.number().min(6).max(180).optional(),fontWeight:z.enum(["normal","bold"]).optional(),
  textAnchor:z.enum(["start","middle","end"]).optional(),text:z.string().max(200).optional(),
  d:pathData.optional(),points:points.optional(),
};
const transformAttrs = {tx:attrs.tx,ty:attrs.ty,rotate:attrs.rotate,scale:attrs.scale,pivotX:attrs.pivotX,pivotY:attrs.pivotY,opacity:attrs.opacity};
const frame = z.object({at:z.number().min(0).max(1),...attrs}).strict();
const transformFrame=z.object({at:z.number().min(0).max(1),...transformAttrs}).strict();
const increasing = (frames: {at:number}[])=>frames.every((f,i)=>i===0||frames[i-1].at<f.at);
const variants = z.array(short).max(8).optional();
const ShapeSchema = z.object({
  type:z.enum(["rect","circle","ellipse","line","path","polygon","polyline","text"]),
  ...attrs,keyframes:z.array(frame).max(20).refine(increasing,"Keyframes must be ordered with unique times").optional(),variants,
}).strict().superRefine((s,ctx)=>{
  const require=(v:unknown,field:string)=>{if(v===undefined)ctx.addIssue({code:"custom",message:field+" is required",path:[field]});};
  if(s.type==="rect"){require(s.width,"width");require(s.height,"height");}
  if(s.type==="circle"){require(s.r,"r");}
  if(s.type==="ellipse"){require(s.rx,"rx");require(s.ry,"ry");}
  if(s.type==="path")require(s.d,"d");
  if(s.type==="polygon"||s.type==="polyline")require(s.points,"points");
  if(s.type==="text")require(s.text,"text");
});
const LayerSchema=z.object({
  name:short.optional(),...transformAttrs,variants,
  keyframes:z.array(transformFrame).max(20).refine(increasing).optional(),
  shapes:z.array(ShapeSchema).min(1).max(40),
}).strict();
const MetricSchema=z.object({
  label:short,unit:z.string().max(20).optional(),decimals:z.number().int().min(0).max(3).optional(),
  values:z.array(z.object({at:z.number().min(0).max(1),value:z.union([n,z.string().max(100)])}).strict()).min(1).max(20).refine(increasing),
}).strict();
export const VectorSceneSchema=z.object({
  version:z.literal(1).default(1),
  width:z.number().int().min(160).max(1600),height:z.number().int().min(100).max(1200),
  duration:z.number().min(1).max(90),
  background:color.optional(),loop:z.boolean().default(true),
  description:z.string().max(500).optional(),
  timeline:z.object({label:short,min:n,max:n,unit:z.string().max(20).optional(),decimals:z.number().int().min(0).max(3).optional()}).strict().refine(v=>v.max>v.min).optional(),
  variantLabel:short.optional(),variants:z.array(short).min(2).max(8).refine(v=>new Set(v).size===v.length).optional(),
  variantCycles:z.number().int().min(1).max(12).default(1),
  metrics:z.array(MetricSchema).max(6).optional(),
  layers:z.array(LayerSchema).min(1).max(20),
}).strict().superRefine((s,ctx)=>{
  if(s.layers.reduce((a,l)=>a+l.shapes.length,0)>160)ctx.addIssue({code:"custom",message:"At most 160 shapes"});
  let frames=0;
  for(const l of s.layers){frames+=l.keyframes?.length||0;for(const sh of l.shapes)frames+=sh.keyframes?.length||0;
    for(const v of [...(l.variants||[]),...l.shapes.flatMap(sh=>sh.variants||[])])if(!s.variants?.includes(v))ctx.addIssue({code:"custom",message:"Unknown variant: "+v});}
  if(frames>500)ctx.addIssue({code:"custom",message:"At most 500 total keyframes"});
});
export type VectorScene=z.infer<typeof VectorSceneSchema>;
export type VectorShape=z.infer<typeof ShapeSchema>;
export type VectorLayer=z.infer<typeof LayerSchema>;
export type VectorMetric=z.infer<typeof MetricSchema>;
export function parseVectorAnimation(raw:unknown):VectorScene|null {
  try {
    if(typeof raw==="string"){if(raw.length>200000)return null;raw=JSON.parse(raw);}
    else if(JSON.stringify(raw).length>200000)return null;
    const r=VectorSceneSchema.safeParse(raw);return r.success?r.data:null;
  }catch{return null;}
}
// The requested output can be text *about* an animation or a browser action,
// not another animation. Inspect the direct object before scene vocabulary.
const nonSceneOutput=/^(?:(?:мне|нам|ещ[её]|пожалуйста|кратк[а-яё]*|коротк[а-яё]*|подробн[а-яё]*|нов[а-яё]*|me|us|please|an?|the|short|brief|quick|detailed|new)\s+){0,5}(?:скрин[а-яё]*|снимок\s+экрана|превью|файл[а-яё]*|таблиц[а-яё]*|список|резюме|пересказ[а-яё]*|описани[а-яё]*|рассказ[а-яё]*|задач[а-яё]*|напоминани[а-яё]*|документ[а-яё]*|письмо|браузер|фотограф[а-яё]*|код|фото|screenshots?|previews?|files?|tables?|lists?|summar(?:y|ies)|descriptions?|stor(?:y|ies)|tasks?|reminders?|documents?|emails?|browser|photos?|code)(?=\s|$|[:,.!?])/iu;
export function wantsVectorAnimation(text:string):boolean{
  const s=text.trim();
  const output=s.match(/^(?:(?:пожалуйста|please),?\s+)?(?:сделай|создай|добавь|напиши|составь|покажи|пришли|make|create|add|write|give|show|send)\s+(.+)$/iu)?.[1];
  if(output&&nonSceneOutput.test(output))return false;
  if(!s||/^(?:что такое|как (?:создать|сделать|нарисовать|анимировать)|объясни как|what (?:is|are)|how (?:to|do i))/iu.test(s)||
    /(?:не (?:надо |нужно )?(?:создавай|делай|генерируй|анимируй)|do not (?:make|generate|create|animate))/iu.test(s))return false;
  return /^\/animate\b/i.test(s)||/(?:векторн[а-яё]*\s+анимац|svg[\s-]*(?:анимац|animation)|animated\s+svg|vector\s+animation|интерактивн[а-яё]*\s+(?:анимац|симуляц|визуализац)|interactive\s+(?:animation|simulation|visualization)|(?:анимируй|оживи|animate)\s+\S|(?:создай|сделай|сгенерируй|нарисуй|покажи|create|make|generate|draw).{0,55}(?:анимац|animation|animated|симуляц))/iu.test(s);
}

// Do not infer the output type from "make/add/change" alone. A follow-up can
// refer to the current scene, one of its objects, or an animation property.
export function isVectorSceneEdit(text:string,previous:string):boolean{
  const prompt=text.trim().toLowerCase();
  if(prompt.length>160 || !previous || !wantsVectorAnimation(previous))return false;
  const edit=/^(?:пожалуйста[, ]+|please[, ]+)?(добавь|измени|поменяй|сделай|замедли|ускорь|убери|add|change|make|edit|remove|slow down|speed up)(?:\s+|$)(.*)$/iu.exec(prompt.replace(/[.!?]+$/u,""));
  if(!edit)return false;
  const [,verb,target]=edit;
  // An explicit new generation is independent; don't feed the previous scene
  // to the provider as though the user had requested a revision.
  if(/^(?:сделай|make)$/u.test(verb)&&wantsVectorAnimation(prompt)
     && !/(?:быстрее|медленнее|плавнее|faster|slower|smoother)/iu.test(target))return false;
  // Distinct deliverables win even when they mention the old subject.
  if(nonSceneOutput.test(target))return false;
  if(!target)return /^(?:замедли|ускорь|slow down|speed up)$/u.test(verb);
  if(/(?:^|\s)(?:в|на|для|из)\s+(?:(?:этой|эту|текущую)\s+)?(?:сцен[аеуы]|анимаци[июя])(?=$|\s)|\b(?:in|to|of|from)\s+(?:the |this )?(?:scene|animation)\b/iu.test(target))return true;
  // Match the thing being edited, not an adjective anywhere in an unrelated
  // request (e.g. "make a green salad" is not a request for a green scene).
  const object=target.replace(/^(?:(?:мне|нам|ещ[её]|пожалуйста|the|a|an|some|another)\s+)*/iu,"");
  if(/^(?:сцен[ауеы]|анимаци[июя]|таймлайн[а-яё]*|длительност[а-яё]*|кадр[а-яё]*|скорость|быстрее|медленнее|плавнее|цвет[а-яё]*|фон(?:а|ом|е|ы)?|снег[ау]?|дожд[ья]|облак[а-яё]*|траектори[а-яё]*|вращени[а-яё]*|прозрачност[а-яё]*|контур[а-яё]*|scene|animation|timeline|duration|frames?|speed|smoother|slower|faster|colou?rs?|background|snow|rain|clouds?|paths?|rotation|opacity|outline)(?=\s|$|[,.:])/iu.test(object))return true;
  if(/^(?:е[её]|его|их|it|them|this)(?:\s|$)/iu.test(target))return true;
  // Compare subject stems (e.g. «мяча» → «мяч», «корабля» → «корабл-»).
  const words=(s:string)=>Array.from(s.toLowerCase().matchAll(/[\p{L}]{3,}/gu),m=>m[0]);
  const stem=(s:string)=>s.replace(/(?:ого|ому|ами|ями|ом|ем|ой|[аяуюыеиь]|s)$/u,"");
  const subjects=new Set(words(previous.slice(0,2000)).filter(w=>!/^(?:сдела|созда|сгенерир|векторн|интерактивн|анимац|пожалуйста|make$|create$|generate$|vector$|interactive$|animation$|the$|and$|for$)/u.test(w)).map(stem));
  return words(target).some(w=>{const s=stem(w);return s.length>=3&&subjects.has(s);});
}

type Value=number|string|undefined;
type AttrSet=Record<string,Value>;
const renderKeys=Object.keys(attrs) as (keyof typeof attrs)[];
const num=(v:Value,fallback:number)=>typeof v==="number"?v:fallback;
function hex(v:string):number[]|null {
  if(!/^#[\da-f]{3}$|^#[\da-f]{6}$/i.test(v))return null;
  const h=v.length===4?v.slice(1).split("").map(x=>x+x).join(""):v.slice(1);
  return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16));
}
function blend(a:Value,b:Value,t:number):Value{
  if(typeof a==="number"&&typeof b==="number")return a+(b-a)*t;
  if(typeof a==="string"&&typeof b==="string"){
    const aa=hex(a),bb=hex(b);
    if(aa&&bb)return "#"+aa.map((x,i)=>Math.round(x+(bb[i]-x)*t).toString(16).padStart(2,"0")).join("");
  }
  return t<1?a:b;
}
function samplePoints(points:{at:number;value:Value}[],p:number):Value {
  if(!points.length)return;
  if(p<=points[0].at)return points[0].value;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];if(p<=b.at)return blend(a.value,b.value,(p-a.at)/(b.at-a.at));
  }
  return points.at(-1)?.value;
}
export function sampleVectorAttrs(base:VectorShape|VectorLayer,p:number):AttrSet {
  const b=base as unknown as AttrSet;
  const f=(base.keyframes||[]) as unknown as (AttrSet&{at:number})[];
  const result:AttrSet={};
  for(const k of renderKeys){
    const value=b[k];
    const list=f.filter(row=>row[k]!==undefined).map(row=>({at:row.at,value:row[k]}));
    let initial=value;
    // Natural transform defaults let the model provide only the ending frame.
    if(initial===undefined){if(k==="tx"||k==="ty"||k==="rotate")initial=0;if(k==="scale"||k==="opacity")initial=1;}
    if(initial!==undefined&&(!list.length||list[0].at!==0))list.unshift({at:0,value:initial});
    const v=samplePoints(list,Math.max(0,Math.min(1,p)));
    if(v!==undefined)result[k]=v;
  }
  return result;
}
export function vectorTransform(a:AttrSet):string {
  const tx=num(a.tx,0),ty=num(a.ty,0),px=num(a.pivotX,0),py=num(a.pivotY,0),rot=num(a.rotate,0),scale=num(a.scale,1);
  return `translate(${tx} ${ty}) translate(${px} ${py}) rotate(${rot}) scale(${scale}) translate(${-px} ${-py})`;
}
export function sampleMetric(metric:VectorMetric,p:number):string{
  const v=samplePoints(metric.values,p);
  return typeof v==="number"?v.toFixed(metric.decimals??(Number.isInteger(v)?0:1))+(metric.unit?" "+metric.unit:""):String(v??"")+(metric.unit?" "+metric.unit:"");
}
export function activeVectorVariant(scene:VectorScene,variant:string,p:number):string|undefined {
  if(!scene.variants)return;
  if(scene.variants.includes(variant))return variant;
  return scene.variants[Math.min(scene.variants.length-1,Math.floor(((p===1 ? .999999:p*scene.variantCycles)%1)*scene.variants.length))];
}
export function vectorVisible(variants:string[]|undefined,active:string|undefined):boolean{return !variants?.length||!!active&&variants.includes(active);}

// Explicit allowlist of attributes. Never spread user/model data into an SVG node.
export function vectorSvgAttributes(type:VectorShape["type"],a:AttrSet) {
  const common={fill:typeof a.fill==="string"?a.fill:(type==="line"||type==="polyline"||type==="path"?"none":"#1d4ed8"),stroke:typeof a.stroke==="string"?a.stroke:"none",strokeWidth:num(a.strokeWidth,1),opacity:num(a.opacity,1),transform:vectorTransform(a)};
  switch(type){
    case "rect":return {...common,x:num(a.x,0),y:num(a.y,0),width:num(a.width,0),height:num(a.height,0),rx:num(a.rx,0),ry:num(a.ry,num(a.rx,0))};
    case "circle":return {...common,cx:num(a.cx,0),cy:num(a.cy,0),r:num(a.r,0)};
    case "ellipse":return {...common,cx:num(a.cx,0),cy:num(a.cy,0),rx:num(a.rx,0),ry:num(a.ry,0)};
    case "line":return {...common,x1:num(a.x1,0),y1:num(a.y1,0),x2:num(a.x2,0),y2:num(a.y2,0)};
    case "path":return {...common,d:String(a.d??"")};
    case "polygon":case "polyline":return {...common,points:String(a.points??"")};
    case "text":return {...common,x:num(a.x,0),y:num(a.y,0),fontSize:num(a.fontSize,16),fontWeight:a.fontWeight==="bold"?"bold":"normal",textAnchor:a.textAnchor==="middle"?"middle" as const:a.textAnchor==="end"?"end" as const:"start" as const};
  }
}
