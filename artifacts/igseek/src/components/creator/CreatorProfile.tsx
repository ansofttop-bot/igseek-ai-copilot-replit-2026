import {useEffect,useRef,useState,type ChangeEvent,type PointerEvent} from "react";
import {Award,ChevronDown,ImagePlus,X} from "lucide-react";
import {useLang} from "@/lib/i18n";
import {encodeCreatorImage,contrastText} from "@/lib/creator-personalization";
import {readCreatorProfile,type CreatorProfile} from "@/lib/creator-profile";
import {creatorRequest} from "./creator-request";
import "./creator-profile.css";

function Card({value,ru}:{value:CreatorProfile;ru:boolean}) {
  return <article className="ig-author-card" style={{backgroundColor:value.color,color:contrastText(value.color)}}>
    <div className="ig-author-head">
      {value.avatar?<img className="ig-author-avatar" src={value.avatar} alt=""/>:<span className="ig-author-avatar">{Array.from(value.name)[0]}</span>}
      <div>
        <div className="ig-author-name"><strong dir="auto">{value.name}</strong>
          {value.emoji&&<img src={value.emoji} alt={ru?"Эмодзи":"Emoji"}/>}
        </div>
        {value.status&&<img className="ig-author-status" src={value.status} alt={ru?"Статус":"Status"}/>}
      </div>
    </div>
    {value.bio&&<div dir="auto">{value.bio}</div>}
    <footer><Award size={20} aria-hidden/>{ru?"Подлинный аккаунт создателя IGseek":"Verified IGseek creator"}</footer>
  </article>;
}

export function PublicCreatorProfile({refresh=0}:{refresh?:number}) {
  const ru=useLang()==="ru";
  const [profile,setProfile]=useState<CreatorProfile|null>(null);
  useEffect(()=>{
    let controller:AbortController;
    function load(){
      controller?.abort();
      const request=controller=new AbortController();
      void fetch("/api/creator/public",{cache:"no-store",credentials:"omit",signal:request.signal})
        .then(r=>r.ok?r.json():null).then(data=>{
          if(!request.signal.aborted)setProfile(readCreatorProfile(data?.profile));
        }).catch(()=>{if(!request.signal.aborted)setProfile(null);});
    }
    load();
    window.addEventListener("igseek:profile-updated",load);
    return ()=>{controller.abort();window.removeEventListener("igseek:profile-updated",load);};
  },[refresh]);
  if(!profile)return null;
  return <details className="ig-author-public">
    <summary><Award size={18} aria-hidden/><strong dir="auto">{profile.name}</strong>
      {profile.emoji&&<img src={profile.emoji} alt=""/>}
      <span>{ru?"Создатель IGseek":"IGseek creator"}</span><ChevronDown size={16} aria-hidden/>
    </summary>
    <Card value={profile} ru={ru}/>
  </details>;
}

function wheelColor(event:PointerEvent<HTMLDivElement>){
  const box=event.currentTarget.getBoundingClientRect();
  const x=(event.clientX-box.left)*2/box.width-1,y=(event.clientY-box.top)*2/box.height-1;
  const hue=(Math.atan2(x,-y)*3/Math.PI+6)%6, saturation=Math.min(1,Math.hypot(x,y));
  return "#"+[5,3,1].map(n=>{
    const k=(n+hue)%6;
    return Math.round(255*(1-saturation*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,"0");
  }).join("");
}

export function CreatorProfileEditor({ownerId}:{ownerId:string}){
  const ru=useLang()==="ru";
  const [draft,setDraft]=useState<CreatorProfile|null>(null);
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  const error=ru?"Не удалось обновить профиль. Попробуйте ещё раз.":"Could not update profile. Try again.";
  useEffect(()=>{
    const controller=request.current=new AbortController();
    void creatorRequest(ownerId,"/api/creator/profile",{signal:controller.signal}).then(data=>{
      const profile=readCreatorProfile((data as {profile:unknown}).profile);
      if(!profile)throw Error();
      if(!controller.signal.aborted)setDraft(profile);
    }).catch(()=>{if(!controller.signal.aborted)setMessage(error);});
    return ()=>controller.abort();
  },[ownerId]);
  if(!draft)return <p role="status">{message||(ru?"Загрузка профиля…":"Loading profile…")}</p>;
  const update=(patch:Partial<CreatorProfile>)=>{setDraft(prev=>prev&&({...prev,...patch}));setMessage("");};
  const assets={avatar:ru?"Аватар":"Avatar",emoji:ru?"Эмодзи":"Emoji",status:ru?"Статус":"Status"};
  async function pick(e:ChangeEvent<HTMLInputElement>,key:keyof typeof assets){
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    setBusy(true);
    try{update({[key]:await encodeCreatorImage(file,"avatar")});}
    catch{setMessage(ru?"Выберите JPG, PNG или WebP до 5 МБ.":"Choose a JPG, PNG or WebP up to 5 MB.");}
    finally{setBusy(false);}
  }
  async function save(){
    if(!draft||busy)return;
    setBusy(true);setMessage("");
    try{
      await creatorRequest(ownerId,"/api/creator/profile",{method:"POST",body:{profile:draft},signal:request.current?.signal});
      setMessage(ru?"Профиль обновлён в Space":"Profile updated in Space");
      window.dispatchEvent(new Event("igseek:profile-updated"));
    }catch{setMessage(error);}finally{setBusy(false);}
  }
  const label=ru?"Цвет профиля":"Profile color";
  return <section className="ig-author-edit" aria-label={ru?"Публичный профиль":"Public profile"}>
    <h3>{ru?"Публичный профиль":"Public profile"}</h3>
    <p>{ru?"Эту карточку видят все в Space.":"Everyone can view this card in Space."}</p>
    <Card value={draft} ru={ru}/>
    <label>{ru?"Имя":"Name"}<input type="text" maxLength={48} value={draft.name} onChange={e=>update({name:e.target.value})}/></label>
    <label>{ru?"О себе":"About"}<input type="text" maxLength={180} value={draft.bio} onChange={e=>update({bio:e.target.value})}/></label>
    <div className="ig-author-colors">
      <div className="ig-author-wheel" aria-hidden onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);update({color:wheelColor(e)});}}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))update({color:wheelColor(e)});}}/>
      <label>{label}<input type="color" value={draft.color} onChange={e=>update({color:e.target.value})}/><code>{draft.color}</code></label>
    </div>
    {(Object.keys(assets) as (keyof typeof assets)[]).map(k=><div key={k} className="ig-author-asset">
      <label><ImagePlus size={17} aria-hidden/>{assets[k]}
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>void pick(e,k)}/>
      </label>
      {draft[k]&&<button type="button" disabled={busy} aria-label={(ru?"Удалить ":"Remove ")+assets[k]} onClick={()=>update({[k]:null})}><X size={15}/></button>}
    </div>)}
    <button type="button" className="ig-creator-primary" disabled={busy||!readCreatorProfile(draft)} onClick={()=>void save()}>
      {ru?"Сохранить публичный профиль":"Save public profile"}
    </button>
    {message&&<p role="status">{message}</p>}
  </section>;
}
