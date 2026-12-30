import test from "node:test";
import assert from "node:assert/strict";
import { runPhoneTurn } from "../src/lib/phone-app-client.ts";

const frame = () => ({frame:crypto.randomUUID(),app:"DeepSeek",steps:0,last:"",
  rows:[{id:0,label:"Новый чат",role:"Button",actions:["tap"]}]});
const turn = () => ({goal:"Открой приложение DeepSeek и новый чат",en:false,signal:new AbortController().signal,
  current:()=>true,status:()=>{},plan:async()=>Response.json({op:"tap",id:0})});
function bridge(t: any, handler: (msg:any,emit:(id:string,status:string,text?:string)=>void)=>void) {
  const events=new EventTarget();
  const emit=(id:string,status:string,text="")=>events.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({id,status,text})}));
  (globalThis as any).window={IGseekDevice:Object.assign(events,{postMessage(raw:string){
    queueMicrotask(()=>handler(JSON.parse(raw),emit));
  }})};
  t.after(()=>delete (globalThis as any).window);
}

test("a fast next screen may precede the previous receipt but is planned sequentially",async t=>{
  let start:any,seq=0,plans=0;
  let previousAck=false;
  const targets:string[]=[];
  bridge(t,(msg,send)=>{
    if(msg.action==="phoneStart"){
      start=msg;
      send(start.id,"partial",JSON.stringify(frame()));
    }else if(msg.action==="phoneStep" && ++seq===1){
      send(start.id,"partial",JSON.stringify({...frame(),steps:1,last:"Новый чат"}));
      // The next partial arrived before the request's own acknowledgment.
      setImmediate(()=>{previousAck=true;send(msg.id,"ok");});
    }else if(msg.action==="phoneStep"){
      assert.equal(msg.proposal.op,"answer");
      send(start.id,"answer","Новый чат открыт.");
      setImmediate(()=>send(msg.id,"ok"));
    }else assert.fail("Unexpected native action: "+msg.action);
  });
  const reply=await runPhoneTurn({...turn(),targetApp:app=>targets.push(app),plan:async s=>{
    plans++;
    if(s.steps===0)return Response.json({op:"tap",id:0});
    assert.equal(previousAck,true);
    return Response.json({op:"answer",text:"Новый чат открыт."});
  }});
  assert.equal(reply,"Новый чат открыт.");
  assert.equal(plans,2);assert.equal(seq,2);
  assert.deepEqual(targets,["DeepSeek","DeepSeek"]);
});

test("launch-only reports the actual app label without creating a model call",async t=>{
  const targets:string[]=[];
  bridge(t,(msg,send)=>send(msg.id,"opened","DeepSeek"));
  const reply=await runPhoneTurn({...turn(),targetApp:app=>targets.push(app),
    plan:async()=>{throw Error("unexpected plan");}});
  assert.match(reply,/DeepSeek/);
  assert.deepEqual(targets,["DeepSeek"]);
});

test("a second unsolicited frame before a native step is sent is stopped, not executed",async t=>{
  let start:any,steps=0;
  bridge(t,(msg,send)=>{
    if(msg.action==="phoneStart"){
      start=msg;send(msg.id,"partial",JSON.stringify(frame()));
      send(msg.id,"partial",JSON.stringify(frame()));
    }else if(msg.action==="phoneStop"){send(start.id,"cancelled");send(msg.id,"ok");}
    else if(msg.action==="phoneStep"){steps++;send(msg.id,"ok");}
  });
  await assert.rejects(runPhoneTurn(turn()),/Не удалось/);
  assert.equal(steps,0);
});

test("terminal native failure while the planner hangs aborts promptly without sending an action",async t=>{
  let start:any,steps=0,stopped=false,planned=false;
  bridge(t,(msg,send)=>{
    if(msg.action==="phoneStart"){
      start=msg;send(msg.id,"partial",JSON.stringify(frame()));
      setImmediate(()=>{assert.equal(planned,true);send(start.id,"incomplete","Экран изменился.");});
    }else if(msg.action==="phoneStep"){steps++;send(msg.id,"ok");}
  });
  const reply=await runPhoneTurn({...turn(),plan:async(_screen,signal)=>{
    planned=true;
    return new Promise<Response>((_resolve,reject)=>signal.addEventListener("abort",()=>{stopped=true;reject(signal.reason);},{once:true}));
  }});
  assert.match(reply,/не полностью.+Экран изменился/);
  assert.equal(stopped,true);assert.equal(steps,0);
});
