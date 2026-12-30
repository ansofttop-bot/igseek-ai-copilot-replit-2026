import test from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { addEnginePreviewPicker, readEnginePreviewSelection, prepareEngineVisualEdit, applyEngineVisualEdit, visualEditRequest } from "../src/lib/engine-visual-edit.ts";
const selection={tag:"button",selector:"#target",id:"target",classes:["cta"],text:"Start now"};
const source={"index.html":'<main><button id="target" class="cta">Start now</button><button>Other</button></main>',"style.css":".cta{color:red}","private.env.js":"PRIVATE_SECRET", "backend.json":"irrelevant"};
const sources=prepareEngineVisualEdit(source,selection);
const response=edits=>"Updated!\n"+String.fromCharCode(96).repeat(3)+"engine-edit\n"+JSON.stringify({edits})+"\n"+String.fromCharCode(96).repeat(3);
test("picker only injects transient script and valid messages",()=>{
  const html=addEnginePreviewPicker("<!doctype html><body><button>Hello</button></body>","test");
  assert.ok(html.startsWith("<!doctype html><script>"));assert.ok(html.endsWith("<body><button>Hello</button></body>"));
  assert.doesNotThrow(()=>new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]));
  assert.equal(readEnginePreviewSelection({tag:"iframe",selector:"iframe"}),null);
  assert.equal(readEnginePreviewSelection({tag:"button",selector:"",id:2}),null);
  assert.deepEqual(readEnginePreviewSelection(selection),selection);
});
test("source context includes real project code and excludes sensitive paths",()=>{
  assert.equal(sources[0].path,"index.html");
  assert.ok(sources.some(s=>s.path==="style.css"));
  assert.doesNotMatch(visualEditRequest("Change selected button",selection,sources),/PRIVATE_SECRET|backend\.json/);
});
test("precise replacement updates only selected source, preserves unrelated content",()=>{
  const result=applyEngineVisualEdit(response([{path:"index.html",before:"Start now",after:"Continue"}]),source,source,sources);
  assert.equal(result.files["index.html"],source["index.html"].replace("Start now","Continue"));assert.equal(result.files["style.css"],source["style.css"]);assert.deepEqual(result.updatedList,["index.html"]);
  assert.equal(result.summary,"Updated!");
});
test("reject unknown, duplicate, stale and overlapping edits atomically",()=>{
  const edit={path:"index.html",before:"Start now",after:"Continue"};
  for(const edits of [
    [{...edit,path:"new.html"}],[{...edit,before:"missing"}],[edit,edit],[{...edit,before:"button"}],[{...edit,before:"Start now",after:"Start now"}]
  ])assert.throws(()=>applyEngineVisualEdit(response(edits),source,source,sources));
  assert.throws(()=>applyEngineVisualEdit(response([edit]),source,{...source,"index.html":source["index.html"]+" "},sources));
  assert.equal(source["index.html"],'<main><button id="target" class="cta">Start now</button><button>Other</button></main>');
});
test("multiple independent changes applied against one original snapshot",()=>{
  const result=applyEngineVisualEdit(response([{path:"index.html",before:"Start now",after:"Continue"},{path:"style.css",before:"color:red",after:"color:blue"}]),source,source,sources);
  assert.equal(result.files["style.css"],".cta{color:blue}");assert.match(result.files["index.html"],/Continue/);
});
