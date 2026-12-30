import {CreatorProfileEditor} from "./CreatorProfile";
import {readCreatorAccess,type CreatorAccess} from "./creator-contract";
import {creatorRequest} from "./creator-request";
import {creatorChatCapability,creatorChatKinds} from "@/lib/creator-chat-contract";
import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,type ChangeEvent} from "react";
import {auth,onAuthStateChanged,type User} from "@/lib/firebase";
import {useLang,useT,type LangCode} from "@/lib/i18n";
import {ArrowUp,ArrowDown,ImagePlus,RotateCcw} from "lucide-react";
import {
  allowCreatorCustomization,loadCreatorAppearance,saveCreatorAppearance,normalizeCreatorAppearance,
  defaultCreatorAppearance,contrastText,FONTS,PRIMARY_SECTIONS,SHORTCUT_SECTIONS,encodeCreatorImage,
  type CreatorAppearance,
} from "@/lib/creator-personalization";
import "./creator-personalization.css";

type Session={
  access:CreatorAccess;ownerId:string;appearance:CreatorAppearance;save:(appearance:CreatorAppearance)=>boolean;
};
export const CreatorPersonalizationContext=createContext<Session|null>(null);
export const useCreatorPersonalization=()=>useContext(CreatorPersonalizationContext);
export function useVerifiedCreatorPersonalization(ownerId:string|null|undefined):Session|null {
  const [verified,setVerified]=useState<{account:User;access:CreatorAccess;appearance:CreatorAppearance}|null>(null);
  const scope=useRef<string|null>(null);
  useEffect(()=>{
    scope.current=ownerId??null;let stopped=false,request:AbortController|undefined;
    const verify=async(account:User|null,reset:boolean)=>{
      request?.abort();if(reset)setVerified(null);
      if(!ownerId||!account||account.uid!==ownerId||account.isAnonymous||ownerId==="guest"||ownerId.startsWith("local_")){setVerified(null);return;}
      const controller=new AbortController();request=controller;
      try{
        const token=await account.getIdToken();
        if(stopped||controller.signal.aborted||auth.currentUser!==account)return;
        const response=await fetch("/api/creator/me",{headers:{authorization:"Bearer "+token},cache:"no-store",signal:controller.signal});
        const data=response.ok?readCreatorAccess(await response.json()):null;
        if(stopped||controller.signal.aborted||auth.currentUser!==account||scope.current!==ownerId)return;
        if(data&&allowCreatorCustomization(ownerId,account.uid,data.role,data.capabilities))setVerified(prev=>({
          account,access:data,appearance:prev?.account===account?prev.appearance:loadCreatorAppearance(localStorage,ownerId)
        }));
        else setVerified(null);
      }catch{if(!stopped&&!controller.signal.aborted&&scope.current===ownerId)setVerified(null);}
    };
    const unsub=onAuthStateChanged(auth,account=>void verify(account,true));
    const refresh=()=>void verify(auth.currentUser,false);
    const interval=window.setInterval(refresh,45_000);window.addEventListener("focus",refresh);window.addEventListener("igseek:creator-consent",refresh);
    return()=>{stopped=true;request?.abort();unsub();window.clearInterval(interval);window.removeEventListener("focus",refresh);window.removeEventListener("igseek:creator-consent",refresh);};
  },[ownerId]);
  const active=verified&&verified.account.uid===ownerId&&verified.account===auth.currentUser&&!verified.account.isAnonymous?verified:null;
  const account=active?.account;
  const firstChat=creatorChatKinds.find(kind=>active?.access.capabilities.includes(creatorChatCapability[kind]));
  useEffect(()=>{
    if(!account||!firstChat)return;
    const controller=new AbortController();
    // Opening one fixed thread provisions all permitted threads atomically.
    void creatorRequest(account.uid,"/api/creator/chats?kind="+firstChat,{signal:controller.signal}).catch(()=>{});
    return ()=>controller.abort();
  },[account,firstChat]);
  const syncEnabled=active?.access.capabilities.includes("creator:dashboard");
  const saveVersion=useRef(0);
  useEffect(()=>{
    if(!account||!syncEnabled)return;
    const controller=new AbortController(),version=saveVersion.current;
    void creatorRequest(account.uid,"/api/creator/profile",{signal:controller.signal}).then(data=>{
      if(!data||typeof data!=="object"||!("appearance" in data)||!data.appearance||
         auth.currentUser!==account||version!==saveVersion.current||controller.signal.aborted)return;
      const appearance=normalizeCreatorAppearance(data.appearance);
      saveCreatorAppearance(localStorage,account.uid,appearance);
      setVerified(prev=>prev?.account===account?{...prev,appearance}:prev);
    }).catch(()=>{ /* Local preferences remain available when offline. */ });
    return ()=>controller.abort();
  },[account,syncEnabled]);
  // Only additive private style properties are applied; preserve the normal theme,
  // accent, stored layouts, settings, and every other user's preferences.
  useLayoutEffect(()=>{
    if(!active)return;
    const root=document.documentElement,appearance=active.appearance;
    if(appearance.tint){root.dataset.creatorTint="";root.style.setProperty("--ig-creator-tint",appearance.tint);}
    if(appearance.accent){root.dataset.creatorAccent="";root.style.setProperty("--ig-creator-accent",appearance.accent);root.style.setProperty("--ig-creator-on-accent",contrastText(appearance.accent));}
    if(appearance.font!=="system"){root.dataset.creatorFont="";root.style.setProperty("--ig-creator-font",FONTS[appearance.font]);}
    if(appearance.wallpaper){root.dataset.creatorWallpaper="";root.style.setProperty("--ig-creator-wallpaper",'url("'+appearance.wallpaper+'")');}
    return()=>{
      delete root.dataset.creatorTint;delete root.dataset.creatorAccent;delete root.dataset.creatorFont;delete root.dataset.creatorWallpaper;
      for(const field of ["tint","accent","on-accent","font","wallpaper"])root.style.removeProperty("--ig-creator-"+field);
    };
  },[active]);
  if(!active || !ownerId)return null;
  return {ownerId,access:active.access,appearance:active.appearance,save:value=>{
    if(scope.current!==ownerId||auth.currentUser!==active.account||active.account.isAnonymous)return false;
    saveVersion.current++;
    const appearance=normalizeCreatorAppearance(value);
    if(!saveCreatorAppearance(localStorage,ownerId,appearance))return false;
    setVerified(prev=>prev?.account===active.account?{...prev,appearance}:prev);return true;
  }};
}

type Label=[string,string,string,string,string];
const langs:Record<LangCode,number>={en:0,ru:1,es:2,fr:3,ar:4};
const words={
  title:["My appearance","Моё оформление","Mi apariencia","Mon apparence","مظهري"],
  local:["Only on this device and this verified account. Nothing is published or transferred to another user.","Только на этом устройстве и в этом подтверждённом аккаунте. Другие пользователи ничего не увидят.","Solo en este dispositivo y esta cuenta verificada. Nada se publica ni se comparte.","Uniquement sur cet appareil et ce compte vérifié. Rien n'est publié ni partagé.","على هذا الجهاز ولهذا الحساب الموثق فقط. لا نشر أو مشاركة."],
  foxColor:["Fox color","Цвет лисы","Color del zorro","Couleur du renard","لون الثعلب"],
  tint:["Surface tint","Оттенок интерфейса","Tono de fondo","Teinte de surface","لون الواجهة"],
  accent:["Accent color","Акцентный цвет","Color de acento","Couleur d'accentuation","اللون المميز"],
  font:["Font","Шрифт","Fuente","Police","الخط"],
  system:["System","Системный","Sistema","Système","النظام"],
  rounded:["Rounded","Скруглённый","Redondeada","Arrondie","مستدير"],
  serif:["Serif","С засечками","Con serifa","Avec empattement","بزوائد"],
  mono:["Monospace","Моноширинный","Monoespaciada","Monospace","ثابت العرض"],
  wallpaper:["Wallpaper","Обои","Fondo","Fond d'écran","الخلفية"],
  avatar:["Fox / avatar","Лиса / аватар","Zorro / avatar","Renard / avatar","الثعلب / الصورة الرمزية"],
  imageNote:["JPG, PNG or WebP up to 5 MB. Images are resized and stored here only.","JPG, PNG или WebP до 5 МБ. Изображения уменьшаются и сохраняются только здесь.","JPG, PNG o WebP hasta 5 MB. Solo se guardan aquí.","JPG, PNG ou WebP jusqu'à 5 Mo. Stockage local uniquement.","JPG أو PNG أو WebP حتى 5 ميغابايت. التخزين محلي فقط."],
  order:["Navigation order","Порядок разделов","Orden de navegación","Ordre de navigation","ترتيب التنقل"],
  moveUp:["Move up","Выше","Subir","Monter","نقل لأعلى"],
  moveDown:["Move down","Ниже","Bajar","Descendre","نقل لأسفل"],
  shortcuts:["Quick shortcuts","Быстрые переходы","Accesos rápidos","Raccourcis","اختصارات"],
  preview:["Preview","Предпросмотр","Vista previa","Aperçu","معاينة"],
  previewText:["Start something new","Начнём что-то новое","Empieza algo nuevo","Commencez quelque chose","ابدأ شيئًا جديدًا"],
  save:["Apply locally","Применить на устройстве","Aplicar aquí","Appliquer ici","تطبيق محليًا"],
  done:["Applied","Применено","Aplicado","Appliqué","تم التطبيق"],
  reset:["Reset draft","Сбросить черновик","Restablecer borrador","Réinitialiser le brouillon","إعادة ضبط المسودة"],
  noColor:["Default","По умолчанию","Predeterminado","Par défaut","افتراضي"],
  clear:["Remove","Убрать","Quitar","Retirer","إزالة"],
  error:["Image unavailable or exceeds limits.","Не удалось обработать изображение или превышен лимит.","Imagen no válida o demasiado grande.","Image non valide ou trop grande.","الصورة غير صالحة أو تتجاوز الحد."],
  saveError:["Could not save on this device. Nothing changed.","Не удалось сохранить на устройстве. Ничего не изменилось.","No se pudo guardar. No hubo cambios.","Impossible d'enregistrer. Rien n'a changé.","تعذّر الحفظ. لم يتغير شيء."],
  busy:["Processing image…","Обработка изображения…","Procesando imagen…","Traitement de l'image…","جارٍ معالجة الصورة…"],
} satisfies Record<string,Label>;
const navNames={chat:"Home",assistant:"Assistant",space:"Space",plugins:"Plugins",more:"More",engine:"Engine",library:"Library",saved:"Saved",projects:"Projects",wave:"Wave"};
export function CreatorCustomization({ownerId,capabilities}:{ownerId:string;capabilities:readonly string[]}){
  const session=useCreatorPersonalization();
  if(!session||session.ownerId!==ownerId||!capabilities.includes("creator:customization"))return null;
  return <><CreatorCustomizationEditor key={ownerId} session={session}/>
    {capabilities.includes("creator:dashboard")&&<CreatorProfileEditor key={"profile-"+ownerId} ownerId={ownerId}/>}</>;
}
function CreatorCustomizationEditor({session}:{session:Session}){
  const lang=useLang(),t=useT(),word=(id:keyof typeof words)=>words[id][langs[lang]];
  const sync=session.access.capabilities.includes("creator:dashboard"),ru=lang==="ru";
  const [draft,setDraft]=useState(session.appearance),[notice,setNotice]=useState<"done"|"error"|"saveError"|null>(null),[busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const dirty=useRef(false);
  useEffect(()=>{if(!dirty.current)setDraft(session.appearance);},[session.appearance]);
  async function apply(){
    if(!session.save(draft)){setNotice("saveError");return;}
    if(!sync){setNotice("done");return;}
    setSaving(true);setNotice(null);
    try{
      await creatorRequest(session.ownerId,"/api/creator/profile",{method:"POST",body:{appearance:draft}});
      setNotice("done");
    }catch{setNotice("saveError");}finally{setSaving(false);}
  }
  const sequence=useRef(0);useEffect(()=>()=>{sequence.current++;},[]);
  const change=<K extends keyof CreatorAppearance>(name:K,value:CreatorAppearance[K])=>{dirty.current=true;setDraft(prev=>({...prev,[name]:value}));setNotice(null);};
  async function pick(event:ChangeEvent<HTMLInputElement>,kind:"avatar"|"wallpaper"){
    const file=event.target.files?.[0];event.target.value="";if(!file)return;
    const id=++sequence.current;setBusy(true);setNotice(null);
    try{const img=await encodeCreatorImage(file,kind);if(sequence.current===id)change(kind,img);}
    catch{if(sequence.current===id)setNotice("error");}finally{if(sequence.current===id)setBusy(false);}
  }
  const move=(index:number,delta:number)=>{
    const order=[...draft.order],n=index+delta;if(n<0||n>=order.length)return;
    [order[index],order[n]]=[order[n],order[index]];change("order",order);
  };
  return <section className="space-y-3 min-w-0" aria-label={word("title")} data-testid="creator-personalization">
    <div><h3 className="font-semibold text-lg">{word("title")}</h3><p className="text-sm text-muted-foreground mt-1">{sync?(ru?"Личные настройки синхронизируются между устройствами.":"Private settings sync across your devices."):word("local")}</p></div>
    <div className="ig-creator-personal-card space-y-3">
      {(["tint","accent","foxColor"] as const).map(field=><div key={field} className="flex flex-wrap gap-2 items-center justify-between"><label htmlFor={"creator-"+field}>{word(field)}</label><div className="flex items-center gap-2"><input id={"creator-"+field} type="color" value={draft[field]||"#7f7f7f"} onChange={e=>change(field,e.target.value)}/><button type="button" className="px-2 text-sm" disabled={!draft[field]} onClick={()=>change(field,null)}>{word("noColor")}</button></div></div>)}
      <label className="flex items-center justify-between gap-2 flex-wrap">{word("font")}<select className="bg-surface border border-border rounded-lg px-2 min-w-0 max-w-full" value={draft.font} onChange={e=>change("font",e.target.value as CreatorAppearance["font"])}>{(Object.keys(FONTS) as (keyof typeof FONTS)[]).map(font=><option key={font} value={font}>{word(font)}</option>)}</select></label>
    </div>
    <div className="ig-creator-personal-card space-y-3">
      <p className="text-xs text-muted-foreground">{sync?(ru?"JPG, PNG или WebP до 5 МБ":"JPG, PNG or WebP up to 5 MB"):word("imageNote")}</p>
      {(["wallpaper","avatar"] as const).map(kind=><div key={kind} className="space-y-1">
        <label htmlFor={"creator-"+kind} className="flex items-center gap-2"><ImagePlus size={16} aria-hidden="true"/>{word(kind)}</label>
        <input id={"creator-"+kind} className="text-xs max-w-full block" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>void pick(e,kind)}/>
        {draft[kind]&&<div className="flex items-center gap-2"><img alt="" className="w-16 h-16 object-cover rounded-lg" src={draft[kind]!}/><button type="button" onClick={()=>change(kind,null)}>{word("clear")}</button></div>}
      </div>)}
    </div>
    <div className="ig-creator-personal-card space-y-2">
      <h4 className="text-sm font-semibold">{word("order")}</h4>
      <ol>{draft.order.map((key,i)=><li className="flex items-center justify-between gap-1" key={key}><span className="min-w-0 break-words">{t(navNames[key])}</span><div className="flex shrink-0 gap-1"><button type="button" className="px-2" aria-label={word("moveUp")+": "+t(navNames[key])} onClick={()=>move(i,-1)} disabled={i===0}><ArrowUp size={16}/></button><button type="button" className="px-2" aria-label={word("moveDown")+": "+t(navNames[key])} onClick={()=>move(i,1)} disabled={i===draft.order.length-1}><ArrowDown size={16}/></button></div></li>)}</ol>
      <h4 className="text-sm font-semibold">{word("shortcuts")}</h4>
      {SHORTCUT_SECTIONS.map(key=><label key={key} className="min-h-11 flex items-center gap-2"><input type="checkbox" checked={draft.shortcuts.includes(key)} onChange={e=>change("shortcuts",e.target.checked?[...draft.shortcuts,key]:draft.shortcuts.filter(x=>x!==key))}/>{t(navNames[key])}</label>)}
    </div>
    <div className="ig-creator-personal-card space-y-2">
      <h4 className="text-sm font-semibold">{word("preview")}</h4>
      <div className="p-3 rounded-xl min-w-0 overflow-hidden text-center" style={{fontFamily:FONTS[draft.font]||undefined,backgroundColor:draft.tint||"var(--ig-ui-bg)",color:draft.tint?contrastText(draft.tint):"var(--ig-ui-text)",backgroundImage:draft.wallpaper?'linear-gradient(rgb(0 0 0 / 70%),rgb(0 0 0 / 70%)),url("'+draft.wallpaper+'")':undefined,backgroundSize:"cover",...(draft.wallpaper?{color:"#fff"}:{})}}>
        {draft.avatar&&<img className="w-16 h-16 rounded-lg mx-auto object-contain" alt="" src={draft.avatar}/>}
        <p className="font-semibold mb-3 break-words">{word("previewText")}</p>
        <span className="inline-block px-3 py-2 rounded-lg text-sm" style={{background:draft.accent||"var(--ig-ui-accent)",color:draft.accent?contrastText(draft.accent):"var(--ig-ui-on-accent)"}}>{t("New chat")}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-xl px-3 bg-foreground text-background font-medium text-sm" disabled={busy||saving} onClick={()=>void apply()}>{saving?"…":sync?(ru?"Сохранить оформление":"Save appearance"):word("save")}</button>
        <button type="button" className="rounded-xl px-3 border border-border inline-flex items-center gap-1 text-sm" disabled={busy} onClick={()=>{dirty.current=true;setDraft(defaultCreatorAppearance());setNotice(null);}}><RotateCcw size={14}/>{word("reset")}</button>
      </div>
      {(busy||notice)&&<p role="status" className="text-sm break-words" aria-live="polite">{sync&&notice==="saveError"?(ru?"Не удалось синхронизировать настройки. Повторите сохранение.":"Sync failed. Save again."):word(busy?"busy":notice!)}</p>}
    </div>
  </section>;
}
export const CREATOR_SHORTCUT_LABELS=navNames;
