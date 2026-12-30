import {useEffect,useRef,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {ShieldCheck} from "lucide-react";
import {auth} from "@/lib/firebase";
import {useLang,type LangCode} from "@/lib/i18n";
import {USER_AGREEMENT_URL,PRIVACY_POLICY_URL} from "@/lib/legal";
import {CREATOR_CONSENT_VERSION,readCreatorAccess,type CreatorAccess} from "./creator-contract";
import {creatorRequest,isCurrentCreatorOwner} from "./creator-request";
import {PollPrompt} from "./PollPrompt";
import "./creator.css";

const consentCopy:Record<LangCode,string[]>={
  ru:["Доступ к кабинету совладельца","Продолжите после ознакомления с условиями. Без согласия специальные функции останутся недоступными.","Пользовательское соглашение","Политика конфиденциальности","Я ознакомился с документами и принимаю условия доступа.","Принять и продолжить","Не сейчас","Не удалось сохранить согласие. Попробуйте ещё раз.","Сохранение…"],
  en:["Access to the co-owner workspace","Continue after reviewing the terms. The private tools remain unavailable until you agree.","Terms of use","Privacy policy","I have read the documents and accept the access terms.","Accept and continue","Not now","Couldn't save your consent. Try again.","Saving…"],
  es:["Acceso al espacio del copropietario","Continúa tras revisar las condiciones. Las funciones privadas requieren tu consentimiento.","Condiciones de uso","Política de privacidad","He leído los documentos y acepto las condiciones de acceso.","Aceptar y continuar","Ahora no","No se pudo guardar el consentimiento. Inténtalo otra vez.","Guardando…"],
  fr:["Accès à l’espace du copropriétaire","Continuez après avoir lu les conditions. Les fonctions privées restent indisponibles sans votre accord.","Conditions d’utilisation","Politique de confidentialité","J’ai lu les documents et j’accepte les conditions d’accès.","Accepter et continuer","Pas maintenant","Impossible d’enregistrer votre accord. Réessayez.","Enregistrement…"],
  ar:["الوصول إلى مساحة المالك المشارك","تابع بعد قراءة الشروط. تبقى الأدوات الخاصة غير متاحة حتى توافق.","شروط الاستخدام","سياسة الخصوصية","قرأت الوثائق وأوافق على شروط الوصول.","قبول ومتابعة","ليس الآن","تعذر حفظ الموافقة. حاول مرة أخرى.","جارٍ الحفظ…"],
};
export function CreatorConsentDialog({ownerId,onComplete,onClose}:{ownerId:string;onComplete:(access:CreatorAccess)=>void;onClose:()=>void}){
  const c=consentCopy[useLang()],[accepted,setAccepted]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const pending=useRef(false),request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const accept=async()=>{
    if(!accepted||pending.current||!isCurrentCreatorOwner(ownerId))return;
    pending.current=true;setBusy(true);setError(false);
    const abort=new AbortController();request.current=abort;
    try{
      await creatorRequest(ownerId,"/api/creator/consent",{method:"POST",body:{accepted:true,version:CREATOR_CONSENT_VERSION},signal:abort.signal});
      const access=readCreatorAccess(await creatorRequest(ownerId,"/api/creator/me",{signal:abort.signal}));
      if(access?.role!=="cofounder"||access.consentRequired)throw new Error("Missing verified grant");
      if(!abort.signal.aborted){window.dispatchEvent(new Event("igseek:creator-consent"));onComplete(access);}
    }catch{if(!abort.signal.aborted)setError(true);}
    finally{if(!abort.signal.aborted){pending.current=false;setBusy(false);}}
  };
  return <Dialog.Root open onOpenChange={open=>{if(!open&&!busy)onClose();}}>
    <Dialog.Portal>
      <Dialog.Overlay className="ig-creator-overlay"/>
      <Dialog.Content className="ig-creator-dialog ig-creator-poll" data-creator-consent
        onPointerDownOutside={e=>e.preventDefault()} onEscapeKeyDown={e=>{if(busy)e.preventDefault();}}>
        <div className="ig-creator-symbol"><ShieldCheck size={23} aria-hidden="true"/></div>
        <Dialog.Title className="ig-creator-section-title">{c[0]}</Dialog.Title>
        <Dialog.Description>{c[1]}</Dialog.Description>
        <div className="ig-creator-legal"><a href={USER_AGREEMENT_URL} target="_blank" rel="noopener noreferrer">{c[2]}</a>
          <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">{c[3]}</a></div>
        <form className="ig-creator-poll-form" onSubmit={e=>{e.preventDefault();void accept();}}>
          <label className="ig-creator-option"><input type="checkbox" checked={accepted} disabled={busy} onChange={e=>setAccepted(e.target.checked)}/><span>{c[4]}</span></label>
          {error&&<p role="alert" className="ig-creator-status">{c[7]}</p>}
          <div className="ig-creator-actions">
            <button type="button" className="ig-creator-secondary" disabled={busy} onClick={onClose}>{c[6]}</button>
            <button type="submit" className="ig-creator-primary" disabled={busy||!accepted}>{busy?c[8]:c[5]}</button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

/** Consent precedes the ordinary public survey so two modal prompts never compete. */
export function CreatorLoginPrompts({ownerId}:{ownerId:string|null}){
  const [state,setState]=useState<{owner:string;step:"consent"|"poll"}|null>(null);
  useEffect(()=>{
    setState(null);let checked:string|null=null,request:AbortController|null=null;
    const stop=auth.onAuthStateChanged(account=>{
      if(!ownerId||!account||account.uid!==ownerId||account.isAnonymous){
        request?.abort();checked=null;setState(null);return;
      }
      if(checked===ownerId)return;
      checked=ownerId;const abort=new AbortController();request=abort;
      void creatorRequest(ownerId,"/api/creator/me",{signal:abort.signal}).then(response=>{
        if(abort.signal.aborted)return;
        const access=readCreatorAccess(response);
        setState({owner:ownerId,step:access?.consentRequired?"consent":"poll"});
      }).catch(()=>{if(!abort.signal.aborted)setState({owner:ownerId,step:"poll"});});
    });
    return()=>{request?.abort();stop();};
  },[ownerId]);
  if(!ownerId||!isCurrentCreatorOwner(ownerId)||state?.owner!==ownerId)return null;
  const proceed=()=>setState({owner:ownerId,step:"poll"});
  return state.step==="consent"?<CreatorConsentDialog key={ownerId} ownerId={ownerId} onClose={proceed} onComplete={proceed}/>:<PollPrompt key={ownerId} ownerId={ownerId}/>;
}
export const creatorConsentLabel=(lang:LangCode)=>consentCopy[lang][0];
