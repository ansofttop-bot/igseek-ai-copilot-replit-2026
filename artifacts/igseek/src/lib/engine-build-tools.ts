const jsonLimit=16_384;
const colorPattern="^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$";
export const ENGINE_TYPE_TOOL={type:"function" as const,function:{name:"engine_infer_json_type",description:"Infer a TypeScript type from an explicit JSON sample only. Never claim it is a validated API contract. Return ordinary example code, not project file blocks unless explicitly requested.",parameters:{type:"object",additionalProperties:false,properties:{json:{type:"string",maxLength:jsonLimit}},required:["json"]}}};
export const ENGINE_CONTRAST_TOOL={type:"function" as const,function:{name:"engine_check_contrast",description:"Calculate WCAG contrast of two explicit opaque sRGB hex colors; evaluate normal and large text AA/AAA. Does not inspect or certify the rendered website.",parameters:{type:"object",additionalProperties:false,properties:{foreground:{type:"string",pattern:colorPattern},background:{type:"string",pattern:colorPattern}},required:["foreground","background"]}}};
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const fail=(error:string)=>({ok:false as const,error});
export function inferEngineType(args:unknown){
  if(!object(args)||Object.keys(args).length!==1||typeof args.json!=="string"||args.json.length>jsonLimit)return fail("invalid_input");
  let value:unknown;try{value=JSON.parse(args.json);}catch{return fail("invalid_json");}
  let remaining=1500;
  function shape(values:unknown[],depth:number):string{
    if(depth>12||(remaining-=values.length)<0)throw Error();
    const scalar=new Set<string>(),objects:Record<string,unknown>[]=[],arrays:unknown[][]=[];
    for(const v of values){
      if(Array.isArray(v))arrays.push(v);else if(object(v))objects.push(v);else if(typeof v==="number"&&!Number.isFinite(v))throw Error();else scalar.add(v===null?"null":typeof v);
    }
    const parts=[...scalar].sort();
    if(arrays.length){const children:unknown[]=[];for(const ar of arrays){if(children.length+ar.length>remaining)throw Error();children.push(...ar);}parts.push("Array<"+(children.length?shape(children,depth+1):"unknown")+">");}
    if(objects.length){
      const fields=new Map<string,unknown[]>();
      for(const obj of objects)for(const[k,v]of Object.entries(obj)){if(k.length>128||(!fields.has(k)&&fields.size>=160))throw Error();const seen=fields.get(k);if(seen)seen.push(v);else fields.set(k,[v]);}
      const rows=[...fields.keys()].sort().map(k=>{const seen=fields.get(k)!;const name=JSON.stringify(k).replace(/[<>\u007f-\uffff]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));return "  ".repeat(depth+1)+name+(seen.length===objects.length?"":"?")+": "+shape(seen,depth+1)+";";});
      parts.push(rows.length?"{\n"+rows.join("\n")+"\n"+"  ".repeat(depth)+"}":"Record<string, unknown>");
    }
    const text=parts.join(" | ");if(text.length>6000)throw Error();return text;
  }
  try{return {ok:true as const,typescript:"export type SamplePayload = "+shape([value],0)+";\n",basis:"supplied_sample_only" as const};}catch{return fail("sample_too_complex");}
}
export function checkEngineContrast(args:unknown){
  if(!object(args)||Object.keys(args).length!==2)return fail("invalid_hex");
  const luminance=(value:unknown):number|null=>{
    if(typeof value!=="string"||!new RegExp(colorPattern).test(value))return null;
    const hex=value.slice(1),full=hex.length===3?[...hex].map(v=>v+v).join(""):hex;
    const linear=[0,2,4].map(pos=>{const s=parseInt(full.slice(pos,pos+2),16)/255;return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;});
    return linear[0]*0.2126+linear[1]*0.7152+linear[2]*0.0722;
  };
  const fg=luminance(args.foreground),bg=luminance(args.background);if(fg===null||bg===null)return fail("invalid_hex");
  const ratio=(Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05);
  return {ok:true as const,ratio,aaNormal:ratio>=4.5,aaLarge:ratio>=3,aaaNormal:ratio>=7,aaaLarge:ratio>=4.5};
}
export function engineDocsQuery(message:string):string|null{
  const request=message.trim();if(request.length>300||/[\r\n\x00-\x1f]/u.test(request))return null;
  const topic=/^(?:(?:please|пожалуйста)[, ]+)?(?:search (?:the web|online) for (?:the |official )?doc(?:umentation|s)|найди в интернете документацию|busca documentación en internet|cherche la documentation en ligne|ابحث في الويب عن وثائق)\s*[:：]?\s+(.+)$/iu.exec(request)?.[1]?.trim();
  return topic&&topic.length<=180?topic:null;
}
