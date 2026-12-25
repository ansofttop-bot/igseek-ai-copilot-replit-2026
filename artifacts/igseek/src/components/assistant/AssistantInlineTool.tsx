import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import "./assistant-inline-tool.css";

/** An ephemeral, explicitly invoked tool in the conversation, not a model message or a modal. */
export function AssistantInlineTool({kind,title,description,closeLabel,onClose,children,bodyClass,icon}:{
  kind:string; title:string; description:string; closeLabel:string; onClose:()=>void;
  children:ReactNode; bodyClass?:string; icon?:ReactNode;
}) {
  const id=useId();
  const heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    const node=heading.current;
    if(!node) return;
    node.focus({preventScroll:true});
    node.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
  },[]);
  return <section data-assistant-inline-tool={kind} aria-labelledby={id} className="ig-inline-tool">
    <header className="ig-inline-tool-header">
      {icon&&<span className="ig-inline-tool-icon" aria-hidden="true">{icon}</span>}
      <h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>
      <button type="button" className="ig-inline-tool-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}><X size={20} aria-hidden="true"/></button>
    </header>
    {description&&<p className="ig-inline-tool-description">{description}</p>}
    <div className={bodyClass||"ig-inline-tool-body"}>{children}</div>
  </section>;
}
