import type { PhoneFrame, PhoneProposal } from "./phone-apps.ts";
import { advance, startNode, type Agenda, type Forecast } from "./phone-agenda.ts";
import { safeComposedText } from "./phone-dialogue.ts";

export type ActionRecord = {
  op:"tap"|"type"|"forward"|"backward"|"gesture";
  target:"back"|"menu"|"profile"|"search"|"submit"|"field"|"other";
  match?:string;
  outcome:"accepted"|"stale"|"failed";
  changed:boolean;
};
export type PhoneTrace = {recent:ActionRecord[]; questions:string[];agenda?:Agenda;motion?:{appeared:number[];moved:number[];gone:number}};

const clean=(s:string)=>s.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase().replace(/ё/gu,"е");
export function controlKind(label:string):ActionRecord["target"] {
  const s=clean(label);
  if (/^(?:back|go back|navigate up|назад|вернуться|перейти назад)$/u.test(s))return "back";
  if (/^(?:open (?:the )?(?:navigation |side |main )?menu|open drawer|navigation drawer|открыть (?:боковое |главное |навигационное )?меню(?: навигации)?|меню|menu)$/u.test(s))return "menu";
  if (/^(?:my profile|your profile|мой профиль|свой профиль|личный профиль|мой аккаунт|my account)$/u.test(s))return "profile";
  if (/^(?:search|поиск|найти|find)$/u.test(s))return "search";
  if (/^(?:отправить|опубликовать|поделиться|позвонить|удалить|купить|оплатить|сохранить|подтвердить|подписаться|send|submit|post|publish|share|call|delete|buy|pay|save|confirm|subscribe)(?=$|[\s:,.])/u.test(s))return "submit";
  return "other";
}

// Only the most recent pending frame exists locally for comparison. Historical
// UI text/coordinates never enter the trace. A match must be a span of the goal.
export class PhoneRun {
  private agenda?:Agenda;
  private pending?:{screen:PhoneFrame;step:PhoneProposal};
  private recent:ActionRecord[]=[];
  private questions:string[]=[];
  private draft?:string;
  private app?:string;
  private replies=0;
  private sent=0;
  private steps=0;
  private verified?:boolean;
  private seen=new Set<string>();

  private readonly goal:string;
  constructor(goal:string) { this.goal=goal; }

  observe(screen:PhoneFrame):PhoneTrace {
    const p=screen.progress;
    if ((this.app && this.app!==screen.app) || screen.steps<this.steps ||
        (this.verified!==undefined && this.verified!==!!p) ||
        (p && (p.replies<this.replies || p.sent<this.sent))) throw Error("Invalid session progress");
    this.app=screen.app;
    this.steps=screen.steps;
    this.verified=!!p;
    const prev=this.pending;
    this.pending=undefined;
    if(prev&&this.agenda)this.agenda=advance(this.agenda,prev.screen,prev.step,screen);
    // Delayed redraws after a wait belong to the preceding accepted action.
    const latest=this.recent.at(-1);
    if (prev?.step.op==="wait" && latest && !latest.changed &&
        JSON.stringify(prev.screen.rows)!==JSON.stringify(screen.rows)) {
      this.recent=[...this.recent.slice(0,-1),{...latest,changed:true}];
    }
    if (prev && p && "id" in prev.step) {
      const {step,screen:before}=prev;
      const last=p.trail.at(-1);
      const accepted=screen.steps>before.steps;
      const outcome=last && last.id===step.id &&
        (last.op===step.op || (step.op==="compose" && last.op==="type")) ? last.outcome : undefined;
      if (outcome==="accepted" && accepted) {
        if (step.op==="compose") this.draft=step.text;
        else {
          const label=before.rows[step.id].label;
          const match=step.op==="type" ? step.text : label;
          const offset=this.goal.toLowerCase().indexOf(match.toLowerCase());
          const record:ActionRecord={
            op:step.op,target:step.op==="type"?"field":controlKind(label),
            ...(offset>=0 && match.length<=100 ? {match:this.goal.slice(offset,offset+match.length)} : {}),
            outcome,changed:JSON.stringify(before.rows)!==JSON.stringify(screen.rows)
          };
          this.recent=[...this.recent,record].slice(-10);
        }
      }
    }
    if (p && p.replies>this.replies && this.draft) {
      if (safeComposedText(this.draft)) {
        this.seen.add(clean(this.draft));
        this.questions=[...this.questions,this.draft].slice(-5);
      }
      this.draft=undefined;
    }
    this.sent=p?.sent??0;
    this.replies=p?.replies??0;
    const trace:PhoneTrace={recent:this.recent,questions:this.questions,...(this.agenda?{agenda:this.agenda}:{})};
    if(prev?.screen.visual&&screen.visual){
      // Give the model current ids for changes only. A repeated shape or
      // ambiguous OCR label has no reliable identity across snapshots.
      const appeared:number[]=[],moved:number[]=[];
      const old=prev.screen.rows;
      const same=(a:PhoneFrame["rows"][number],b:PhoneFrame["rows"][number])=>a.label===b.label&&a.role===b.role;
      for(const r of screen.rows){
        if(!r.box||r.role==="VisualCanvas")continue;
        const matches=old.filter(o=>same(o,r));
        if(!matches.length)appeared.push(r.id);
        else if(matches.length===1&&screen.rows.filter(o=>same(o,r)).length===1){
          const [l,t,u,v]=matches[0].box!;
          if(Math.abs(l+u-r.box[0]-r.box[2])>=40||Math.abs(t+v-r.box[1]-r.box[3])>=40)moved.push(r.id);
        }
      }
      trace.motion={appeared,moved,gone:old.filter(o=>!screen.rows.some(r=>same(o,r))).length};
    }
    return trace;
  }

  sentStep(screen:PhoneFrame,step:PhoneProposal,nodes?:Forecast) {
    if(nodes&&screen.progress&&!screen.progress.canCompose){
      const revised:Agenda={nodes,done:[],pending:null,misses:0};
      if(startNode(revised,screen,step)!==null)this.agenda=revised;
    }
    if(step.op==="compose" && this.seen.has(clean(step.text)))throw Error("Duplicate draft");
    this.pending={screen,step};
  }
}
