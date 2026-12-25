import { parseVectorAnimation, VECTOR_ANIMATION_LANGUAGE } from "./vector-animation";
export const VECTOR_ANIMATION_TOOL = {
  type:"function" as const,
  function:{
    name:"create_vector_animation",
    description:"Create a REAL interactive vector animation in the conversation, not a video, raster image, code block, or file-only answer. Generate a detailed scene using vector shapes, layered artwork, animated keyframes, controls, and optional live metrics. The renderer supplies play/pause, scrubber, reset, and a variant selector; no script or HTML is allowed. Call once with complete scene. For simulations like decay over years, set timeline min/max to actual years and metrics/visual changes at matching normalized times. Aim for 15–50 carefully drawn shapes rather than a single placeholder.",
    parameters:{
      type:"object",
      properties:{
        title:{type:"string",description:"Short localized title."},
        scene:{type:"object",description:"Scene JSON. Required width,height,duration,layers; optional version=1, background hex, loop=true, timeline {label,min,max,unit?,decimals?}, variants [strings], variantLabel, variantCycles, metrics [{label,unit?,decimals?,values:[{at,value}]}]. layers:[{name?,tx?,ty?,scale?,rotate?,pivotX?,pivotY?,opacity?,variants?:[exact variant name],keyframes?:[{at,tx?,ty?,scale?,rotate?,opacity?}],shapes:[{type:'rect'|'circle'|'ellipse'|'line'|'path'|'polygon'|'polyline'|'text', x?,y?,width?,height?,cx?,cy?,r?,rx?,ry?,x1?,y1?,x2?,y2?,d?:SVG path,points?:SVG point string,text?,fontSize?,fontWeight?:'normal'|'bold',textAnchor?:'start'|'middle'|'end',fill?:hex color or none,stroke?,strokeWidth?,opacity?,tx?,ty?,rotate?,scale?,pivotX?,pivotY?,variants?:[name],keyframes?:[{at:0..1, ANY of those attributes except type/variants/keyframes}]}]}]. Keyframes strictly ordered normalized 0..1, default transform is zero/scale1. Layer transforms move a group together. Every shape must have its required geometry (rect width,height, circle r, path d etc). No URLs, markup, JS, CSS, or images.",
          properties:{version:{type:"integer",enum:[1]},width:{type:"integer",minimum:160,maximum:1600},height:{type:"integer",minimum:100,maximum:1200},duration:{type:"number",minimum:1,maximum:90},background:{type:"string"},loop:{type:"boolean"},description:{type:"string"},timeline:{type:"object"},variants:{type:"array",items:{type:"string"}},variantLabel:{type:"string"},variantCycles:{type:"integer"},metrics:{type:"array",items:{type:"object"}},layers:{type:"array",items:{type:"object",description:"Layer with shapes and optional animated transforms/variants."}}},
          required:["width","height","duration","layers"]
        }
      },required:["title","scene"]
    }
  }
};
export function createVectorAnimationArtifact(args:Record<string,unknown>,id:string){
  const scene=parseVectorAnimation(args.scene);
  if(!scene||typeof args.title!=="string"||!args.title.trim()||args.title.length>160)return {ok:false as const,error:"Invalid scene. Use the documented layer/shape geometry, strict ascending keyframes (0..1), hex colors, and known variants. No SVG markup/HTML/scripts. Correct and retry."};
  const artifact={id,title:args.title.trim(),language:VECTOR_ANIMATION_LANGUAGE,content:JSON.stringify(scene)};
  return {ok:true as const,artifact};
}

// Some compatible providers buffer large function arguments or stop before the
// tool call completes. The explicit animation path requests the same structured
// tool input as one compact JSON completion instead. Never render its raw text.
export const VECTOR_GENERATION_PROMPT = [
  "You are IGseek's vector animation generator. Return only one complete valid JSON object, no reasoning, no code fences: {\"title\":\"...\",\"scene\":{...},\"reply\":\"short Markdown reply in the user's language\"}.",
  "Create a complete artistic animated SVG scene using the declarative schema below. Do not write SVG markup, scripts, HTML, external links or raster image instructions. The client supplies play/pause, slider, reset, speed and variants.",
  VECTOR_ANIMATION_TOOL.function.parameters.properties.scene.description,
  "Prioritize a coherent composition, a few carefully drawn paths, smooth numeric interpolation and realistic values. Keep the complete scene compact, usually 8–30 shapes and 2–6 sorted keyframes per moving shape. Do not include an SVG background image or giant repeated particles; use layers, grouped transforms and repeated small shapes. Match requested controls, timeline and metrics. For a day/night selector use variants:'Day','Night' as array and exact variants on layers; never use additional arbitrary fields.",
  'Minimal example: {"title":"Moving ball","scene":{"width":640,"height":360,"duration":6,"background":"#e7edf5","timeline":{"label":"Time","min":0,"max":6,"unit":"s"},"metrics":[{"label":"Height","unit":"px","values":[{"at":0,"value":0},{"at":0.5,"value":150},{"at":1,"value":0}]}],"layers":[{"shapes":[{"type":"rect","x":0,"y":310,"width":640,"height":50,"fill":"#7c9a63"},{"type":"circle","cx":320,"cy":285,"r":25,"fill":"#f97316","keyframes":[{"at":0,"cy":285},{"at":0.5,"cy":135},{"at":1,"cy":285}]}]}]},"reply":"## Animation ready\\n**Drag the timeline** to explore."}',
].join("\n\n");

export function decodeVectorModelCompletion(raw:string):Record<string,unknown>|null {
  if(typeof raw!=="string"||raw.length>300000)return null;
  try {
    let candidate:unknown;
    const trimmed=raw.trim();
    if(trimmed.startsWith("data:")){
      let text="",args="";
      for(const row of trimmed.split(/\r?\n/)){
        if(!row.startsWith("data:"))continue;
        const chunk=row.slice(5).trim();if(chunk==="[DONE]")continue;
        const msg=JSON.parse(chunk)?.choices?.[0]?.delta;
        if(typeof msg?.content==="string")text+=msg.content;
        if(typeof msg?.tool_calls?.[0]?.function?.arguments==="string")args+=msg.tool_calls[0].function.arguments;
      }
      candidate=args||text;
    }else{
      const wrapper=JSON.parse(trimmed);
      const msg=wrapper?.choices?.[0]?.message;
      if(msg)candidate=msg.tool_calls?.find((t:any)=>t?.function?.name==="create_vector_animation")?.function?.arguments??msg.content;
      else candidate=wrapper;
    }
    if(typeof candidate==="string"){
      const clean=candidate.replace(/<think>[\s\S]*?<\/think>/gi,"").trim();
      const start=clean.indexOf("{"),end=clean.lastIndexOf("}");
      if(start<0||end<=start)return null;
      candidate=JSON.parse(clean.slice(start,end+1));
    }
    if(!candidate||typeof candidate!=="object"||Array.isArray(candidate))return null;
    return candidate as Record<string,unknown>;
  }catch{return null;}
}
