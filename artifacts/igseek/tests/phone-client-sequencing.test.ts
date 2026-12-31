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

test("auth refresh retries planning once with the same frame and never retries dispatch",async t=>{
  let id="",attempts=0,steps=0;
  const input=frame();
  bridge(t,(msg,send)=>{
    if(msg.action==="phoneStart"){id=msg.id;send(id,"partial",JSON.stringify(input));}
    if(msg.action==="phoneStep"){steps++;send(msg.id,"ok");send(id,"answer","OK");}
  });
  const answer=await runPhoneTurn({...turn(),plan:async (s,_,trace,refresh)=>{
    assert.equal(s.frame,input.frame);
    assert.deepEqual(trace,{recent:[],questions:[]});
    assert.equal(refresh,attempts===1);
    if(++attempts===1)return new Response(null,{status:401});
    return Response.json({op:"answer",text:"OK"});
  }});
  assert.equal(answer,"OK");assert.equal(attempts,2);assert.equal(steps,1);
});

test("lost native terminal callback does not hold the WebView open after planner failure",{timeout:1500},async t=>{
  let steps=0,stops=0;
  bridge(t,(msg,send)=>{
    if(msg.action==="phoneStart")send(msg.id,"partial",JSON.stringify(frame()));
    if(msg.action==="phoneStep")steps++;
    if(msg.action==="phoneStop"){assert.equal(msg.notice,"timeout");stops++;send(msg.id,"ok");}
  });
  await assert.rejects(runPhoneTurn({...turn(),plan:async()=>Response.json({code:"action_step_timeout"},{status:504})}),/не успела/);
  assert.equal(steps,0);assert.equal(stops,1);
});

test("a native interruption during planning aborts even a detached stalled body and preserves the reason",{timeout:1500},async t=>{
  let stopped=false,ending="",steps=0;
  bridge(t,(msg,send)=>{
    if(msg.action==="phoneStart"){
      assert.equal(msg.protocol,2);send(msg.id,"partial",JSON.stringify(frame()));
      setImmediate(()=>send(msg.id,"interrupted"));
    }
    if(msg.action==="phoneStep")steps++;
  });
  const answer=await runPhoneTurn({...turn(),onNativeEnd:s=>{ending=s;},plan:async(_,signal)=>{
    signal.addEventListener("abort",()=>{stopped=true;},{once:true});
    return new Response(new ReadableStream({start(){}}));
  }});
  assert.match(answer,/Приложение сменилось/);
  assert.equal(stopped,true);assert.equal(ending,"interrupted");assert.equal(steps,0);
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
