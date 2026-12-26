import test from "node:test";
import assert from "node:assert/strict";
import {parseMicroTool,calculateMicroTool,initialMicroValues,buildMicroToolHtml,buildMicroToolEmbed,microSubmission,microSubmissionsJson,complexProjectIntent,microMailDraft,validMicroRecipient} from "../src/lib/micro-tool.ts";
import {fixture} from "./micro-tool-fixture.mjs";
test("local tile calculator: decimals, editable fields, cost, bounds",()=>{
  const t=parseMicroTool(JSON.stringify(fixture));assert.ok(t);assert.equal(t.kind,"calculator");
  const values=initialMicroValues(t),r=calculateMicroTool(t,values);
  assert.ok(r.every(x=>x.ok));assert.ok(Math.abs(r[0].value-13.2)<1e-10);assert.ok(Math.abs(r[1].value-6468)<1e-8);
  const x=calculateMicroTool(t,{...values,length:"5,5",waste:"20"});assert.ok(x[0].ok);assert.ok(Math.abs(x[0].value-19.8)<1e-9);
  assert.equal(calculateMicroTool(t,{...values,width:""})[0].reason,"missing");
  assert.equal(calculateMicroTool(t,{...values,width:"-2"})[0].reason,"invalid");
  assert.equal(calculateMicroTool(t,{...values,length:"999999999",width:"999999999"})[0].reason,"limit");
});
test("reject injection and malformed schema, extra fields, unknown reference, too much AST",()=>{
  const changed=fn=>{const x=structuredClone(fixture);fn(x);assert.equal(parseMicroTool(x),null);};
  changed(x=>x.title='<img src=x onerror=alert(1)>');
  changed(x=>x.title='Bad\u202eorder');
  changed(x=>x.fields[0].initial=Infinity);
  changed(x=>x.fields[0].id="constructor");
  changed(x=>x.fields[1].id=x.fields[0].id);
  changed(x=>x.fields[0].initial=-5);
  changed(x=>x.outputs[0].expr={op:"eval",args:[{op:"ref",id:"length"}]});
  changed(x=>x.outputs[0].expr={op:"ref",id:"arbitrary"});
  changed(x=>x.outputs[0].expr={op:"number",value:3});
  changed(x=>x.outputs[0].digits=99);
  changed(x=>x.followUp.destination="https://invalid.example");
  changed(x=>x.followUp.fields[0].kind="password");
  changed(x=>{let e={op:"ref",id:"length"};for(let i=0;i<9;i++)e={op:"abs",args:[e]};x.outputs[0].expr=e;});
  assert.equal(parseMicroTool("x".repeat(16001)),null);assert.equal(parseMicroTool("{}"),null);assert.equal(parseMicroTool(null),null);
});
test("bounded domain and division failures",()=>{
 const sample={kind:"calculator",title:"Ratio",description:"",fields:[{id:"a",label:"A",unit:"",initial:4,min:null,max:null},{id:"b",label:"B",unit:"",initial:0,min:null,max:null}],outputs:[{label:"Result",unit:"",digits:2,expr:{op:"div",args:[{op:"ref",id:"a"},{op:"ref",id:"b"}]}}]};
 const t=parseMicroTool(sample);assert.ok(t);
 assert.equal(calculateMicroTool(t,initialMicroValues(t))[0].reason,"division");
 const pow=parseMicroTool({...sample,outputs:[{...sample.outputs[0],expr:{op:"pow",args:[{op:"ref",id:"a"},{op:"ref",id:"b"}]}}]});
 assert.equal(calculateMicroTool(pow,{a:"2",b:"13"})[0].reason,"limit");
 assert.equal(calculateMicroTool(pow,{a:"-1",b:".5"})[0].reason,"domain");
});
test("only explicit local entries; required inputs, invalid email, export calculations",()=>{
 const t=parseMicroTool(fixture),v=initialMicroValues(t);
 assert.equal(microSubmission(t,v,{name:"",email:"",consent:false}).ok,false);
 assert.equal(microSubmission(t,v,{name:"Name",email:"not email",consent:true}).ok,false);
 const s=microSubmission(t,v,{name:"Name",email:"x@example.invalid",consent:true});assert.ok(s.ok);
 assert.ok(Math.abs(s.submission.calculation.results["Площадь покупки"]-13.2)<1e-10);
 const parsed=JSON.parse(microSubmissionsJson(t,[s.submission]));assert.equal(parsed.records.length,1);assert.equal(parsed.records[0].data.email,"x@example.invalid");
 assert.ok(!buildMicroToolHtml(t).includes("x@example.invalid"));
});
test("self-contained embed: trusted renderer, sandbox and CSP; model strings stay JSON",()=>{
 const t=parseMicroTool({...fixture,title:'A "quote" & special ’ text'});
 const html=buildMicroToolHtml(t,true),line=buildMicroToolEmbed(t,true);
 assert.match(html,/default-src 'none'/);assert.match(html,/connect-src 'none'/);assert.match(html,/form-action 'none'/);
 assert.match(line,/sandbox="allow-scripts allow-downloads"/);assert.match(line,/referrerpolicy="no-referrer"/);assert.doesNotMatch(line,/allow-same-origin|\r|\n/);
 assert.match(html,/\\u0026/);assert.doesNotMatch(html,/<script[^>]+src=|fetch\(|XMLHttpRequest/);
 assert.equal(buildMicroToolEmbed({...fixture,title:"</script>"}),null);
});
test("complex intent only flags explicit project signals",()=>{
 assert.ok(complexProjectIntent("Создай полноценный интернет-магазин с оплатой"));
 assert.ok(complexProjectIntent("Build a full-stack CRM with backend"));
 assert.equal(complexProjectIntent("Нужен калькулятор расчёта плитки для клиентов на сайт с отправкой заявки"),false);
 assert.equal(complexProjectIntent("Расскажи как устроен backend"),false);
});

test("mail draft only with explicit owner-supplied recipient, no injection or data in embed",()=>{
  const t=parseMicroTool(fixture),s=microSubmission(t,initialMicroValues(t),{name:"A & B",email:"lead@example.invalid",consent:true});
  assert.ok(s.ok);
  for(const invalid of ["owner@example.invalid?bcc=x@y.io","owner@example.invalid\r\nBcc:x@y.io","owner@example.invalid,other@example.invalid","https://example.invalid","owner@localhost"]){
    assert.equal(validMicroRecipient(invalid),false);assert.equal(microMailDraft(invalid,s.submission),null);
  }
  assert.ok(validMicroRecipient("owner+team@example.invalid"));
  const href=microMailDraft("owner+team@example.invalid",s.submission);
  assert.match(href,/^mailto:owner\+team@example.invalid\?subject=/);assert.match(href,/lead%40example.invalid/);
  const html=buildMicroToolHtml(t,true,"owner+team@example.invalid");
  assert.match(html,/owner\+team@example.invalid/);assert.doesNotMatch(html,/lead@example.invalid/);
  const iframe=buildMicroToolEmbed(t,true,"owner+team@example.invalid");
  assert.match(iframe,/allow-top-navigation-to-custom-protocols/);assert.doesNotMatch(iframe,/allow-same-origin|allow-forms|allow-popups/);
  assert.doesNotMatch(buildMicroToolEmbed(t,true),/owner\+team@example.invalid|allow-top-navigation-to-custom-protocols/);
  assert.equal(parseMicroTool({...fixture,recipient:"owner@example.invalid"}),null);
});
