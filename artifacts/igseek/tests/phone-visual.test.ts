import {test} from "node:test";
import assert from "node:assert/strict";
import {phoneFrame, phoneProposal, routePhoneIntent, type PhoneFrame} from "../src/lib/phone-apps.ts";
import {forecast,isAgenda,queued,readForecast,terminal,type Agenda} from "../src/lib/phone-agenda.ts";
import {PhoneRun} from "../src/lib/phone-run.ts";
import {planPhoneStep} from "../src/lib/phone-planner.ts";

function frame(...names:string[]):PhoneFrame {
  return {app:"Prism",frame:crypto.randomUUID(),last:"",steps:0,progress:{
    v:1,canCompose:false,awaiting:"idle",typed:0,sent:0,replies:0,waits:0,trail:[]},
    rows:names.map((label,id)=>({id,label,actions:["tap"],role:"Button"}))};
}
function visual(...names:string[]):PhoneFrame {
  const s=frame(...names,"Canvas");
  s.visual={v:1,width:1080,height:1920,scanMs:150};
  s.rows=s.rows.map((r,i)=>({...r,role:i===names.length?"VisualCanvas":"VisualText",actions:["gesture"],
    box:i===names.length?[0,0,1000,1000]:[200,200,600,400]}));
  return s;
}
const goal="Открой приложение Prism и пройди уровень до надписи «VICTORY»";
const ok=(out:unknown)=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(out)}}]});
const signal=new AbortController().signal;
const actions:Agenda={nodes:[
  {target:"Menu",action:"tap",after:[],expect:"Library"},
  {target:"Library",action:"tap",after:[0],expect:"Archive"},
  {target:"Archive",action:"tap",after:[0,1],expect:"History"}],pending:null,done:[],misses:0};

test("Visual opt-in and strict local geometry, no gesture downgrade",()=>{
  const f=visual("MAP");
  const gesture={op:"gesture",id:0,ms:95,paths:[[220,220,220,220]]};
  assert.deepEqual(phoneFrame(f),f);
  assert.deepEqual(phoneProposal(gesture,f,goal),gesture);
  assert.ok(phoneProposal({...gesture,paths:[[220,230,780,700],[750,500,250,230]]},f,goal));
  for(const paths of [[],[[220,220,976,25]],[[0,0,250,230]],[[220,220,220,222],[220,220,480,460]],
    [[220,220,220,260],[400,230,600,500],[250,250,400,900]],[[600,250,320,280]],[[202.1,220,250,460]]])
    assert.equal(phoneProposal({...gesture,paths},f,goal),null);
  for(const ms of [44,1501,"80",90.5])assert.equal(phoneProposal({...gesture,ms},f,goal),null);
  assert.equal(phoneProposal({...gesture,screen:"raw"},f,goal),null);
  assert.equal(phoneProposal({op:"tap",id:0},f,goal),null);
  assert.equal(phoneFrame({...f,progress:undefined}),null);
  assert.equal(phoneFrame({...f,progress:{...f.progress,canCompose:true}}),null);
  assert.equal(phoneFrame({...f,visual:{...f.visual,pixels:"raw"}}),null);
  assert.equal(phoneFrame({...f,rows:f.rows.slice(0,1)}),null);
  const {visual:_,...legacy}=f;
  assert.equal(phoneFrame(legacy),null);
  assert.equal(phoneProposal(gesture,frame("MAP"),goal),null);
});

test("Dependency ordering, ambiguity, bounded retries and private or unsafe labels",()=>{
  assert.ok(isAgenda(actions));
  assert.equal(forecast([{...actions.nodes[0],after:[0]}]),false);
  assert.equal(forecast([{...actions.nodes[0],id:1}]),false);
  for(const target of ["Buy","Pay","Отправить","login","email@host","Code 123456","Canvas","Save"])
    assert.equal(forecast([{...actions.nodes[0],target}]),false);
  assert.equal(isAgenda({...actions,done:[2]}),false);
  assert.equal(readForecast(new Headers({"x-igseek-action-plan":"%zz"})),undefined);
  const a={...actions,done:[0]};
  assert.equal(queued(a,frame("Archive"),goal),null);
  assert.equal(queued(a,frame("Library","Library"),goal),null);
  assert.equal(queued({...a,misses:1},frame("Library"),goal),null);
  assert.deepEqual(queued(a,frame("Back","Library"),goal),{op:"tap",id:1});
  assert.equal(queued(a,frame("Library","Archive"),goal),null);
});

test("Receipts distinguish stale actions from delayed redraws, preserving the queue through waits",()=>{
  const f=frame("Menu"),p={op:"tap" as const,id:0};
  const run=new PhoneRun(goal);
  run.observe(f);
  run.sentStep(f,p,actions.nodes);
  const r=frame("Library");
  r.progress!.trail=[{...p,outcome:"stale"}];
  assert.deepEqual(run.observe(r).agenda?.done,[]);
  run.sentStep(f,p,actions.nodes);
  const slow=frame("Menu");slow.steps=1;slow.progress!.trail=[{...p,outcome:"accepted"}];
  assert.equal(run.observe(slow).agenda?.pending,0);
  run.sentStep(slow,{op:"wait"});
  const next=frame("Library");next.steps=1;
  next.progress!.trail=[{op:"wait",id:-1,outcome:"accepted"}];
  assert.deepEqual(run.observe(next).agenda?.done,[0]);
});

test("Motion feedback describes current controls without retaining old ids or UI text",()=>{
  const run=new PhoneRun(goal);
  const a=visual("TARGET","Previous text"),b=visual("BLOCK","TARGET");
  run.observe(a);
  run.sentStep(a,{op:"wait"});
  b.rows[1].box=[400,200,800,400];
  const trace=run.observe(b);
  assert.deepEqual(trace.motion,{appeared:[0],moved:[1],gone:1});
  assert.equal(JSON.stringify(trace).includes("Previous text"),false);
});

test("Stop cancels an in-flight visual plan and suppresses late retries",async()=>{
  const c=new AbortController();let calls=0;
  const planned=planPhoneStep(visual("START"),goal,c.signal,async()=>{
    calls++;c.abort();return ok({op:"gesture",id:0,ms:90,paths:[[300,300,300,300]]});
  });
  await assert.rejects(planned,{name:"AbortError"});
  assert.equal(calls,1);
});

test("No false success from colors, a defeat, old ids or an unsupported final claim",async()=>{
  const f=visual("DEFEAT");
  assert.equal(terminal(f,goal,[0]),false);
  assert.equal(terminal(f,"Clear the dungeon",[0]),false);
  assert.equal(terminal(visual("VICTORY"),goal,[1]),false);
  assert.equal(terminal(visual("VICTORY"),goal,[0]),true);
  const result=await planPhoneStep(f,goal,signal,async()=>ok({op:"answer",text:"OK",evidence:[0]}));
  assert.equal((await result.json()).op,"incomplete");
  assert.equal(terminal(frame("Menu"),"Open the archive",[0],actions),false);
});

test("Ordinary app queue follows verified dependencies with randomized current ids",async()=>{
  const ms:number[]=[];
  let planned=0;
  const command="Открой приложение Prism и найди историю через библиотеку и архив";
  for(let n=0;n<24;n++){
    const run=new PhoneRun(command);
    let id=-1;
    for(let i=0;i<3;i++){
      const target=actions.nodes[i].target;
      const f=(i+n)%2?frame("Back",target):frame(target,"Back");
      f.steps=i;
      if(i)f.progress!.trail=[{op:"tap",id,outcome:"accepted"}];
      const trace=run.observe(f);
      const start=performance.now();
      const result=await planPhoneStep(f,command,signal,async()=>{
        planned++;return ok({op:"tap",id:f.rows.find(r=>r.label===target)!.id,plan:actions.nodes});
      },()=>true,trace);
      const step=await result.json();
      if(i)ms.push(performance.now()-start);
      assert.equal(result.headers.get("x-igseek-action-planner"),i?"queue":"model");
      assert.deepEqual(step,{op:"tap",id:(i+n)%2?1:0});
      id=step.id;
      run.sentStep(f,step,readForecast(result.headers));
    }
    const last=frame("History");last.steps=3;
    last.progress!.trail=[{op:"tap",id,outcome:"accepted"}];
    assert.deepEqual(run.observe(last).agenda?.done,[0,1,2]);
  }
  assert.equal(planned,24);
  ms.sort((a,b)=>a-b);
  console.log("24/24 local routes, 48 queued steps, p50="+ms[24].toFixed(3)+"ms p95="+ms[45].toFixed(3)+"ms (no network)");
});

test("Natural app and game instructions remain distinct from questions and quoted examples",()=>{
  assert.equal(routePhoneIntent("Зачисти данж в Prism").kind,"lookup");
  assert.equal(routePhoneIntent("В приложении Prism удерживай кнопку прыжка").kind,"direct");
  assert.equal(routePhoneIntent("Как пройти уровень в Prism?").kind,"none");
  assert.equal(routePhoneIntent("Переведи «Пройди уровень в Prism»").kind,"none");
});
