import {useEffect,useState,type CSSProperties,type ReactNode} from "react";
import {FONTS} from "@/lib/creator-personalization";
import {OriginMark} from "@/components/owner/OwnerShared";
import {OriginOrbit,type OriginProfile} from "@/components/owner/OriginProfile";

/** The authenticated founder's actual main account identity, not a second public-card copy. */
export function OwnerMainProfile({profile,email,entry}:{profile:OriginProfile;email:string;entry:ReactNode}){
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[profile.avatar]);
 const style={"--owner-profile-accent":profile.color,fontFamily:FONTS[profile.font]||undefined,
   ...(profile.background?{backgroundImage:"url("+profile.background+")"}:{})} as CSSProperties;
 return <section className="ig-account-owner-hero" data-owner-main-profile data-owner-avatar={!!profile.avatar&&!failed} data-image={!!profile.background} style={style} aria-label="IGseek Origin">
   <OriginOrbit className="ig-account-owner-orbit"/>
   <div className="ig-account-owner-profile">
     <div className="ig-account-owner-avatar" aria-hidden="true">
       {profile.avatar&&!failed?<img src={profile.avatar} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<OriginMark/>}
     </div>
     <div className="ig-account-owner-ident">
       <div className="ig-account-owner-name-row">
         <strong className="ig-account-owner-name" dir="auto">{profile.displayName}{profile.emoji&&" "+profile.emoji}</strong>
         <span className="ig-account-owner-check" aria-label="Verified IGseek Origin" title="Verified IGseek Origin"><OriginMark/></span>
       </div>
       <p className="ig-account-owner-title">{profile.title}</p>
       {email&&<p className="ig-account-owner-email" dir="auto">{email}</p>}
       {profile.status&&<p className="ig-account-owner-status" dir="auto">{profile.status}</p>}
     </div>
   </div>
   {(profile.bio||profile.signature)&&<div className="ig-account-owner-about">
     {profile.bio&&<p dir="auto">{profile.bio}</p>}{profile.signature&&<p className="ig-account-owner-signature" dir="auto">{profile.signature}</p>}
   </div>}
   <div className="ig-account-owner-actions">
     <span className="ig-account-owner-wordmark">IGseek <strong>Origin</strong></span>
     {entry}
   </div>
 </section>;
}
