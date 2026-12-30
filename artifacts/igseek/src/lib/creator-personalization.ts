/** Device-local cosmetic preferences. Never treat a stored value as a role or permission. */
export const PRIMARY_SECTIONS=["chat","assistant","space","plugins","more"] as const;
export const SHORTCUT_SECTIONS=["engine","library","saved","projects","wave"] as const;
export type PrimarySection=typeof PRIMARY_SECTIONS[number];
export type ShortcutSection=typeof SHORTCUT_SECTIONS[number];
export const FONTS={
  system:"",
  rounded:'ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif',
  serif:'Georgia, "Times New Roman", serif',
  mono:'ui-monospace, SFMono-Regular, Consolas, monospace',
} as const;
export type CreatorAppearance={
  foxColor:string|null; tint:string|null; accent:string|null; font:keyof typeof FONTS;
  wallpaper:string|null; avatar:string|null; order:PrimarySection[]; shortcuts:ShortcutSection[];
};
export const defaultCreatorAppearance=():CreatorAppearance=>({
  foxColor:null,tint:null,accent:null,font:"system",wallpaper:null,avatar:null,order:[...PRIMARY_SECTIONS],shortcuts:[],
});
export const creatorAppearanceKey=(ownerUid:string)=>"igseek:creator-appearance:v1:"+encodeURIComponent(ownerUid);
export const allowCreatorCustomization=(ownerUid:string|null,authUid:string|null,role:unknown,capabilities:unknown)=>{
  return !!ownerUid && ownerUid===authUid && ownerUid!=="guest" && !ownerUid.startsWith("local_") &&
    role==="cofounder" && Array.isArray(capabilities) && capabilities.includes("creator:customization");
};
function hex(v:unknown){return typeof v==="string"&&/^#[a-f0-9]{6}$/i.test(v)?v.toLowerCase():null;}
export function safeCreatorImage(v:unknown,limit:number):string|null {
  // The only persisted format is a bounded, raster JPEG re-encoded by canvas.
  // Never accept SVG, executable data, arbitrary URLs or CSS fragments.
  if(typeof v!=="string"||v.length>limit||!/^data:image\/jpeg;base64,\/[0-9A-Za-z+/]+={0,2}$/u.test(v))return null;
  try {const bytes=atob(v.slice("data:image/jpeg;base64,".length));return bytes.charCodeAt(0)===255&&bytes.charCodeAt(1)===216&&bytes.charCodeAt(2)===255&&bytes.charCodeAt(bytes.length-2)===255&&bytes.charCodeAt(bytes.length-1)===217?v:null;}catch{return null;}
}
function uniqueAllowed<T extends string>(input:unknown,allowed:readonly T[]):T[]{
  return Array.isArray(input)?[...new Set(input.filter(v=>allowed.includes(v)))].slice(0,allowed.length):[];
}
export function normalizeCreatorAppearance(raw:unknown):CreatorAppearance {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return defaultCreatorAppearance();
  const o=raw as Record<string,unknown>,order=uniqueAllowed(o.order,PRIMARY_SECTIONS);
  return {
    foxColor:hex(o.foxColor),tint:hex(o.tint),accent:hex(o.accent),
    font:typeof o.font==="string"&&Object.hasOwn(FONTS,o.font)?o.font as keyof typeof FONTS:"system",
    wallpaper:safeCreatorImage(o.wallpaper,800_000), avatar:safeCreatorImage(o.avatar,200_000),
    order:[...order,...PRIMARY_SECTIONS.filter(v=>!order.includes(v))],
    shortcuts:uniqueAllowed(o.shortcuts,SHORTCUT_SECTIONS),
  };
}
export function loadCreatorAppearance(storage:Pick<Storage,"getItem">,uid:string) {
  try{return normalizeCreatorAppearance(JSON.parse(storage.getItem(creatorAppearanceKey(uid))||"null"));}catch{return defaultCreatorAppearance();}
}
export function saveCreatorAppearance(storage:Pick<Storage,"setItem">,uid:string,raw:CreatorAppearance){
  try{storage.setItem(creatorAppearanceKey(uid),JSON.stringify(normalizeCreatorAppearance(raw)));return true;}catch{return false;}
}
export function orderedCreatorSections<T extends readonly [PrimarySection,...unknown[]]>(sections:readonly T[],appearance:CreatorAppearance|null){
  if(!appearance)return sections;
  return appearance.order.flatMap(key=>sections.filter(s=>s[0]===key));
}
export function contrastText(color:string):"#000000"|"#ffffff" {
  if(!hex(color))return "#ffffff";
  const values=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
  const luminance=0.2126*values[0]+0.7152*values[1]+0.0722*values[2];
  return luminance>=Math.sqrt(1.05*.05)-.05?"#000000":"#ffffff";
}
export async function encodeCreatorImage(file:File,kind:"wallpaper"|"avatar"):Promise<string>{
  if(file.size>5*1024*1024||file.size<12||!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("image-type");
  const a=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const jpeg=a[0]===255&&a[1]===216&&a[2]===255;
  const png=a[0]===137&&a[1]===80&&a[2]===78&&a[3]===71&&a[4]===13&&a[5]===10&&a[6]===26&&a[7]===10;
  const webp=String.fromCharCode(...a.slice(0,4))==="RIFF"&&String.fromCharCode(...a.slice(8,12))==="WEBP";
  if(!(jpeg&&file.type==="image/jpeg"||png&&file.type==="image/png"||webp&&file.type==="image/webp"))throw Error("image-type");
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>24_000_000)throw Error("image-size");
    const avatar=kind==="avatar",max=avatar?320:1440,limit=avatar?200_000:800_000;
    const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext("2d");if(!ctx)throw Error("image-decode");
    ctx.fillStyle="#ececec";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    for(const quality of [.84,.65,.45,.28]){
      const url=safeCreatorImage(canvas.toDataURL("image/jpeg",quality),limit);if(url)return url;
    }
    throw Error("image-size");
  }finally{URL.revokeObjectURL(url);}
}
