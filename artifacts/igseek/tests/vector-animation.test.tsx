import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {parseVectorAnimation,sampleVectorAttrs,sampleMetric,activeVectorVariant,wantsVectorAnimation,vectorSvgAttributes} from "../src/lib/vector-animation";
import {createVectorAnimationArtifact} from "../src/lib/vector-animation-tool";
import {VectorAnimationCard} from "../src/components/workspace/VectorAnimationCard";
const scene={
  width:640,height:360,duration:12,loop:false,background:"#e8eff4",
  timeline:{label:"Годы",min:2000,max:2024,unit:"г."},variants:["Зима","Лето"],variantCycles:2,
  metrics:[{label:"Коррозия",unit:"%",values:[{at:0,value:0},{at:1,value:98}]}],
  layers:[{name:"Кузов",shapes:[{type:"rect",x:50,y:120,width:400,height:120,rx:35,fill:"#64748b",keyframes:[{at:0,fill:"#64748b"},{at:1,fill:"#a0522d"}]},{type:"circle",cx:130,cy:243,r:40,fill:"#222222"},{type:"text",x:12,y:30,text:"Гаражи",fill:"black"},{type:"path",d:"M10 10 L100 20 Z",fill:"#abc",opacity:0,keyframes:[{at:1,opacity:1}]}]},
    {name:"Снег",variants:["Зима"],shapes:[{type:"circle",cx:21,cy:10,r:4,fill:"#ffffff",keyframes:[{at:1,cy:360}]}]}]
};
test("Vector animation intent is separate from questions and raster image requests",()=>{
  for(const p of ["Сделай интерактивную векторную анимацию автомобиля","Create an animated SVG","Анимируй движение планет","/animate a car"])assert.equal(wantsVectorAnimation(p),true,p);
  for(const p of ["Что такое векторная анимация?","Как создать анимацию?","Создай фото автомобиля","Не делай анимацию"])assert.equal(wantsVectorAnimation(p),false,p);
});
test("Validated scene is genuinely time-varying, controlled by metrics and weather",()=>{
  const parsed=parseVectorAnimation(scene);assert.ok(parsed);
  const a=sampleVectorAttrs(parsed.layers[0].shapes[0],0),b=sampleVectorAttrs(parsed.layers[0].shapes[0],.5),c=sampleVectorAttrs(parsed.layers[0].shapes[0],1);
  assert.notEqual(a.fill,b.fill);assert.equal(c.fill,"#a0522d");assert.equal(sampleMetric(parsed.metrics![0],.5),"49 %");
  assert.equal(activeVectorVariant(parsed,"Зима",1),"Зима");assert.equal(activeVectorVariant(parsed,"__auto__",.3),"Лето");
  assert.equal(vectorSvgAttributes("rect",a).width,400);
});
test("Invalid and executable scene data are rejected",()=>{
  assert.equal(parseVectorAnimation({...scene,layers:[{shapes:[{type:"script",text:"alert(1)"}]}]}),null);
  for(const bad of [{type:"rect",width:10,height:10,fill:"url(https://evil.invalid/x)"},{type:"path",d:"<script>alert(1)</script>"},{type:"rect",width:10,height:10,onClick:"alert(1)"},{type:"circle",r:10,variants:["Unknown"]},{type:"circle",r:10,keyframes:[{at:.9,cx:1},{at:.1,cx:2}]}]){
    assert.equal(parseVectorAnimation({...scene,layers:[{shapes:[bad]}]}),null);
  }
  assert.equal(parseVectorAnimation("x".repeat(200001)),null);
});
test("Artifact is validated and directly renders real inline SVG and interactive controls",()=>{
  const result=createVectorAnimationArtifact({title:"Гаражи – проверка",scene},"test");assert.equal(result.ok,true);
  if(!result.ok)throw Error();
  assert.equal(result.artifact.language,"vector-animation");
  const html=renderToStaticMarkup(createElement(VectorAnimationCard,{title:result.artifact.title,content:result.artifact.content,ru:true}));
  assert.match(html,/<svg[^>]*viewBox="0 0 640 360"/);
  assert.match(html,/<rect[^>]*width="400"/);
  assert.match(html,/Коррозия/);assert.match(html,/type="range"/);assert.match(html,/Зима/);assert.match(html,/Лето/);
  assert.doesNotMatch(html,/<iframe|<script/);
});
