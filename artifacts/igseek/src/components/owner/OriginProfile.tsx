import {useEffect,useState,type ChangeEvent,type CSSProperties} from "react";
import {useLang,localeFor} from "@/lib/i18n";
import {FONTS,encodeCreatorImage,safeCreatorImage} from "@/lib/creator-personalization";
import {row,rows,string,validDate,type Row} from "./owner-client";
import {DateValue,KeyValues,MutationFeedback,OriginMark,ResourceStatus,SectionHead,useOwnerCopy,useOwnerMutation,useOwnerResource} from "./OwnerShared";
import "./owner.css";
type Theme="system"|"light"|"dark";
type Font=keyof typeof FONTS;
type Editable={displayName:string;bio:string;color:string;theme:Theme;font:Font;avatar:string|null;background:string|null;emoji:string|null;status:string|null;signature:string};
export type OriginProfile=Editable&{badge:"Origin";title:"Founder & Owner of IGseek"};
const themes=["system","light","dark"] as const,fonts=Object.keys(FONTS) as Font[];
const initial=():Editable=>({displayName:"IGseek",bio:"",color:"#a74c50",theme:"dark",font:"system",avatar:null,background:null,emoji:null,status:null,signature:""});
const unsafe=/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;
const plain=(v:unknown,limit:number,allowEmpty=false):v is string=>typeof v==="string"&&v.length<=limit&&(allowEmpty||!!v.trim())&&!unsafe.test(v);
function editable(value:unknown):Editable|null{
 const p=row(value);
 if(!plain(p.displayName,48)||!plain(p.bio,240,true)||!plain(p.signature,80,true)||
   !/^#[0-9a-f]{6}$/i.test(string(p.color))||!themes.includes(p.theme as Theme)||!fonts.includes(p.font as Font))return null;
 const avatar=safeCreatorImage(p.avatar,200_000),background=safeCreatorImage(p.background,800_000);
 if(p.avatar!==null&&!avatar||p.background!==null&&!background)return null;
 if(p.emoji!==null&&(!plain(p.emoji,32)||!/^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji_Modifier}|\uFE0F|\u200D|[0-9#*\u20e3])+$/u.test(p.emoji)))return null;
 if(p.status!==null&&!plain(p.status,80))return null;
 return {displayName:p.displayName.trim(),bio:p.bio.trim(),color:string(p.color).toLowerCase(),theme:p.theme as Theme,font:p.font as Font,avatar,background,
   emoji:p.emoji===null?null:string(p.emoji).trim(),status:p.status===null?null:string(p.status).trim(),signature:p.signature.trim()};
}

export function readOriginProfile(value:unknown):OriginProfile|null{
 const p=row(value),e=editable(value);
 return p.badge==="Origin"&&p.title==="Founder & Owner of IGseek"&&e?{...e,badge:"Origin",title:"Founder & Owner of IGseek"}:null;
}
type Release={id:string;title:string;summary:string;publishedAt:string;signature:"IGseek Origin"};
function releaseHistory(value:unknown):Release[]{return rows(value).flatMap(p=>string(p.id)&&string(p.title)&&validDate(p.publishedAt)&&p.signature==="IGseek Origin"?[{
 id:string(p.id),title:string(p.title),summary:string(p.summary),publishedAt:p.publishedAt,signature:"IGseek Origin" as const}]:[]);}
export function OriginBadge(){return <span className="ig-origin-feed-badge" aria-label="IGseek Origin · Founder & Owner of IGseek" title="IGseek Origin · Founder & Owner of IGseek" data-origin-badge><OriginMark/> Origin</span>;}
function Timeline({items}:{items:Release[]}){
 const c=useOwnerCopy(),lang=useLang();
 return <section className="ig-origin-timeline"><h4>{c.timeline}</h4>{items.length?items.map(item=><article key={item.id}>
   <strong dir="auto">{item.title}</strong><small style={{display:"block"}}>{DateValue(item.publishedAt,lang)} · {item.signature}</small>{item.summary&&<p dir="auto">{item.summary}</p>}
 </article>):<p className="ig-owner-muted">{c.empty}</p>}</section>;
}
export function OriginOrbit({className="ig-origin-orbit"}:{className?:string}){
 return <svg className={className} viewBox="0 0 640 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
   <path d="M-90 220C95 62 258 26 405 85S658 267 765 36" />
   <path d="M-70 252C108 104 252 54 421 116S655 298 755 68" className="ig-origin-orbit-secondary"/>
   <ellipse cx="474" cy="142" rx="188" ry="76" transform="rotate(-18 474 142)" className="ig-origin-orbit-ellipse"/>
  </svg>;
}
export function OriginCard({profile,items,preview=false}:{profile:Editable;items:Release[];preview?:boolean}){
 const c=useOwnerCopy();
 const styles={fontFamily:FONTS[profile.font]||undefined,"--owner-accent":profile.color,...(profile.background?{backgroundImage:"url("+profile.background+")"}:{})} as CSSProperties;
 return <article className="ig-origin-card" data-origin-card={preview?"preview":"public"} data-image={!!profile.background} data-theme={profile.theme} style={styles}>
  <OriginOrbit/>

  <div className="ig-origin-head">
   {profile.avatar?<img className="ig-origin-avatar" src={profile.avatar} alt="" referrerPolicy="no-referrer"/>:<div className="ig-origin-avatar"><OriginMark/></div>}
   <div className="ig-origin-identity"><strong dir="auto">{profile.displayName||c.origin}{profile.emoji&&" "+profile.emoji}</strong>
    <p>{c.founder}</p>{profile.status&&<p dir="auto">{profile.status}</p>}</div>
  </div>
  <span className="ig-owner-badge"><OriginMark/> {c.origin}{preview?" · "+c.preview:""}</span>
  {profile.bio&&<p className="ig-origin-bio" dir="auto">{profile.bio}</p>}
  {profile.signature&&<p className="ig-origin-signature" dir="auto">{profile.signature}</p>}
  <Timeline items={items}/>
 </article>;
}
export function PublicOriginProfile({refresh=0}:{refresh?:number}){
 const [value,setValue]=useState<{profile:OriginProfile;timeline:Release[]}|null>(null);
 useEffect(()=>{
   let controller:AbortController;
   const load=()=>{controller?.abort();const req=controller=new AbortController();
     void fetch("/api/owner?section=public-origin",{credentials:"omit",cache:"no-store",signal:req.signal}).then(response=>response.ok?response.json():null).then(data=>{
       if(req.signal.aborted)return;const d=row(data),profile=d.ok===true?readOriginProfile(d.profile):null;setValue(profile?{profile,timeline:releaseHistory(d.timeline)}:null);
     }).catch(()=>{if(!req.signal.aborted)setValue(null);});
   };
   load();window.addEventListener("igseek:origin-updated",load);
   return()=>{controller?.abort();window.removeEventListener("igseek:origin-updated",load);};
 },[refresh]);
 return value?<div className="ig-origin-public" data-public-origin><OriginCard profile={value.profile} items={value.timeline}/></div>:null;
}
export function OriginSection({mode}:{mode:"profile"|"releases"}){
 const c=useOwnerCopy(),lang=useLang(),resource=useOwnerResource("origin"),data=resource.data,revision=string(data?.revision),history=releaseHistory(data?.timeline);
 const [profile,setProfile]=useState<Editable>(initial),[release,setRelease]=useState({title:"",summary:"",publishedAt:""}),[fileBusy,setFileBusy]=useState(false),[error,setError]=useState("");
 const [receipt,setReceipt]=useState("");
 useEffect(()=>{const p=editable(data?.profile);if(resource.status==="ready")setProfile(p??initial());},[data,resource.status]);
 const mutation=useOwnerMutation(resource.call,r=>{setReceipt(string(r.revision));setRelease({title:"",summary:"",publishedAt:""});window.dispatchEvent(new Event("igseek:origin-updated"));void resource.refresh();});
 const busy=mutation.busy||!!mutation.review||mutation.blocked||fileBusy;
 const complete=(r:Row)=>r.ok===true&&r.state==="succeeded"&&!!string(r.revision)&&!!readOriginProfile(r.profile);
 const patch=(p:Partial<Editable>)=>setProfile(old=>({...old,...p}));
 async function pick(event:ChangeEvent<HTMLInputElement>,key:"avatar"|"background"){
   const file=event.target.files?.[0];event.target.value="";if(!file)return;setFileBusy(true);setError("");
   try{patch({[key]:await encodeCreatorImage(file,key==="avatar"?"avatar":"wallpaper")});}catch{setError(c.imageError);}finally{setFileBusy(false);}
 }
 function previewProfile(){
   const exact=editable(profile);if(!exact||!revision)return;
   void mutation.prepare({action:"prepare",expectedRevision:revision,profile:exact},r=>{
     const actionId=string(r.actionId),p=row(r.preview),next=editable(p.profile);
     if(!actionId||!validDate(r.expiresAt)||p.expectedRevision!==revision||!next)return null;
     return {expiresAt:r.expiresAt,body:{action:"confirm",expectedRevision:revision,profile:next,actionId,confirm:true},
       summary:[[c.target,c.origin],[c.action,c.publishProfile]],extra:<OriginCard profile={next} items={history} preview/>};
   });
 }
 function previewRelease(){
   if(!revision||!release.title.trim()||!release.summary.trim()||!release.publishedAt||!Number.isFinite(Date.parse(release.publishedAt)))return;
   const entry={title:release.title.trim(),summary:release.summary.trim(),publishedAt:new Date(release.publishedAt).toISOString()};
   void mutation.prepare({action:"prepareTimeline",expectedRevision:revision,entry},r=>{
     const actionId=string(r.actionId),p=row(r.preview),e=row(p.entry);
     if(!actionId||!validDate(r.expiresAt)||p.expectedRevision!==revision||!string(e.title)||!validDate(e.publishedAt))return null;
     const exact={title:string(e.title),summary:string(e.summary),publishedAt:e.publishedAt};
     return {expiresAt:r.expiresAt,body:{action:"confirmTimeline",expectedRevision:revision,entry:exact,actionId,confirm:true},summary:[[c.target,c.timeline],[c.releaseTitle,exact.title],[c.releaseSummary,exact.summary],[c.date,DateValue(exact.publishedAt,lang)]],extra:<p>{c.releaseNote}</p>};
   });
 }
 return <section className="ig-owner-section" data-owner-section={mode}>
  <SectionHead title={c[mode]} refresh={async()=>{if(await resource.refresh())mutation.clearBlock();}} loading={resource.status==="loading"||mutation.busy||!!mutation.review}/>
  <ResourceStatus status={resource.status} onRetry={resource.refresh}/>
  {resource.status==="ready"&&mode==="profile"&&<>
   <p className="ig-owner-muted">{c.publicNote}</p>
   <OriginCard profile={profile} items={history} preview/>
   {revision?<div className="ig-owner-panel">
    <div className="ig-owner-fields"><label>{c.name}<input dir="auto" value={profile.displayName} maxLength={48} disabled={busy} onChange={e=>patch({displayName:e.target.value})}/></label>
    <label>{c.profileStatus}<input dir="auto" value={profile.status??""} maxLength={80} disabled={busy} onChange={e=>patch({status:e.target.value||null})}/></label></div>
    <label>{c.bio}<textarea dir="auto" value={profile.bio} maxLength={240} disabled={busy} onChange={e=>patch({bio:e.target.value})}/></label>
    <div className="ig-owner-fields"><label>{c.color}<input type="color" value={profile.color} disabled={busy} onChange={e=>patch({color:e.target.value})}/></label>
    <label>{c.theme}<select aria-label={c.theme} value={profile.theme} disabled={busy} onChange={e=>patch({theme:e.target.value as Theme})}>{themes.map(k=><option key={k} value={k}>{c[k]}</option>)}</select></label>
    <label>{c.font}<select aria-label={c.font} value={profile.font} disabled={busy} onChange={e=>patch({font:e.target.value as Font})}>{fonts.map(k=><option key={k} value={k}>{c[k]}</option>)}</select></label>
    <label>{c.emoji}<input dir="auto" value={profile.emoji??""} maxLength={32} disabled={busy} onChange={e=>patch({emoji:e.target.value||null})}/></label></div>
    <label>{c.signature}<input dir="auto" value={profile.signature} maxLength={80} disabled={busy} onChange={e=>patch({signature:e.target.value})}/></label>
    {(["avatar","background"] as const).map(k=><div className="ig-owner-row" key={k}><label style={{flex:1,minWidth:0}}>{c[k]}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>void pick(e,k)}/></label>{profile[k]&&<button type="button" className="ig-owner-btn" disabled={busy} onClick={()=>patch({[k]:null})}>{c.remove}</button>}</div>)}
    {error&&<p role="alert">{error}</p>}
    <button className="ig-owner-primary" disabled={busy||!editable(profile)} type="button" onClick={previewProfile}>{c.publishProfile}</button>
   </div>:<p role="alert">{c.unavailable}</p>}
   <MutationFeedback mutation={mutation} validate={complete}/>
  </>}
  {resource.status==="ready"&&mode==="releases"&&<>
   <div className="ig-owner-panel"><Timeline items={history}/></div>
   {revision?<div className="ig-owner-panel"><h4>{c.newRelease}</h4><p className="ig-owner-muted">{c.releaseNote}</p>
    <label>{c.releaseTitle}<input value={release.title} maxLength={100} disabled={busy} onChange={e=>setRelease({...release,title:e.target.value})}/></label>
    <label>{c.releaseSummary}<textarea value={release.summary} maxLength={600} disabled={busy} onChange={e=>setRelease({...release,summary:e.target.value})}/></label>
    <label>{c.publishedAt}<input type="datetime-local" value={release.publishedAt} disabled={busy} onChange={e=>setRelease({...release,publishedAt:e.target.value})}/></label>
    <button className="ig-owner-primary" disabled={busy||!release.title.trim()||!release.summary.trim()||!release.publishedAt} type="button" onClick={previewRelease}>{c.preview}</button>
   </div>:<p role="alert">{c.unavailable}</p>}
   <MutationFeedback mutation={mutation} validate={complete}/>
  </>}
  {receipt&&<p role="status">{c.id}: <bdi>{receipt}</bdi></p>}
 </section>;
}
