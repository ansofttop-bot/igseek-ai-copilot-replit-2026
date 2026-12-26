import {test} from "node:test";
import assert from "node:assert/strict";
import {buildFeatureSource,featureImageBytes,featureDocumentText,FEATURE_PHOTO_MARKER} from "../src/lib/feature-source.ts";
import {resolveFeatureVideoSources,readCaptionText} from "../src/lib/feature-source-server.ts";
const data="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=";
const wrap=(name,body)=>"<!--IGFILE:"+encodeURIComponent(JSON.stringify({name}))+"-->\n"+body+"\n<!--/IGFILE-->";
const captions="WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nCells divide through mitosis.\n\n00:00:02.500 --> 00:00:05.000\nChromosomes replicate before division.\n";
test("latest prompt, parsed PDF text, wrappers and raw photo deduplicated",()=>{
  const text=wrap("Lecture.pdf","[Document] **Lecture.pdf** (1 KB)\n```text\n--- Page 1 ---\nMitosis creates two daughter cells.\n```");
  const source=buildFeatureSource("![lecture-photo.png]("+data+")"+"\n"+text+"\nCreate a quiz",[{name:"lecture-photo.png",dataUrl:data,type:"image/png"},{name:"Lecture.pdf",dataUrl:"data:application/pdf;base64,NA=="}]);
  assert.equal(source.question,"Create a quiz");assert.equal(source.error,undefined);
  assert.deepEqual(source.sources,[{name:"Lecture.pdf",text:"--- Page 1 ---\nMitosis creates two daughter cells.",clipped:false}]);
  assert.equal(source.images.length,1);assert.equal(source.images[0].dataUrl,data);
  assert.ok(!JSON.stringify(source.sources).includes("base64"));
});
test("photo selection requires the current valid raster payload",()=>{
  const source=buildFeatureSource("Make a quiz from the photo",[{name:"book.png",dataUrl:data,type:"image/png"}],[{name:"book.png",text:FEATURE_PHOTO_MARKER}]);
  assert.equal(source.error,undefined);assert.equal(source.sources.length,0);assert.equal(source.images.length,1);
  assert.ok(buildFeatureSource("Make a quiz",[],[{name:"book.png",text:FEATURE_PHOTO_MARKER}]).error);
  assert.equal(featureImageBytes(data.replace("image/png","image/jpeg")),null);
  assert.equal(featureImageBytes(data.replace("image/png","image/svg+xml")),null);
  assert.equal(featureImageBytes(data,"image/jpeg"),null);
  assert.equal(featureImageBytes("https://localhost/a.png"),null);
});
test("scan, failed parser, corrupt binary and malformed wrappers never become evidence",()=>{
  assert.equal(featureDocumentText("[Document] **scan.pdf** (1 MB)\n```text\n[PDF содержит 3 стр., но не содержит встроенного текстового слоя — вероятно это скан.]\n```"),null);
  assert.equal(featureDocumentText("[Attachment] **bad.pdf** (1 MB) — failed to parse: nope"),null);
  assert.equal(featureDocumentText("PK\x03\x04 bad"),null);
  assert.ok(buildFeatureSource(wrap("broken.pdf","[Attachment] **bad.pdf** (1 MB) — failed to parse: nope")+"\nCreate a quiz").error);
  assert.ok(buildFeatureSource("Create quiz\n<!--IGFILE:abc-->garbage").error);
});
test("watch URLs, bare video links and unknown video hosts without transcript are not evidence",()=>{
  for(const q of ["Create a quiz from https://www.youtube.com/watch?v=abc","Сделай тест по видео youtu.be/abc","Create a quiz from video https://example.com/watch/123"]){
    const source=buildFeatureSource(q);assert.ok(source.error);assert.equal(source.sources.length,0);
  }
  const supplied=buildFeatureSource("Create a quiz from https://youtu.be/abcd\nTranscript: Chromosomes replicate during interphase.");
  assert.equal(supplied.error,undefined);assert.equal(supplied.sources[0].text,"Chromosomes replicate during interphase.");
  const attachment=buildFeatureSource("Create a quiz from https://youtu.be/abcd",[],[{name:"Captions.vtt",text:captions}]);assert.equal(attachment.error,undefined);
  assert.equal(buildFeatureSource("Make a quiz on photosynthesis").error,undefined);
});
test("actual timestamped captions, no HTML/metadata, one public HTTPS caption link",async()=>{
  assert.match(readCaptionText(captions),/Cells divide through mitosis/);
  assert.equal(readCaptionText("<html>\n\n00:00:00.000 --> 00:00:02.500\nA description is not a transcript</html>"),null);
  const input=buildFeatureSource("Create a quiz from video https://youtu.be/abc and captions https://example.com/public.vtt");
  let calls=0;
  const fetched=await resolveFeatureVideoSources(input,undefined,async(url,request,options)=>{
    calls++;assert.equal(url,"https://example.com/public.vtt");assert.equal(request.headers.authorization,undefined);assert.equal(options.maxRedirects,0);
    return new Response(captions,{headers:{"content-type":"text/vtt"}});
  });
  assert.equal(calls,1);assert.equal(fetched.error,undefined);assert.match(fetched.sources[0].text,/Chromosomes replicate/);
  for(const bad of ["https://127.0.0.1/a.vtt","https://user:pass@example.com/a.vtt","http://example.com/a.vtt","https://example.com:8443/a.vtt"]){
    calls=0;assert.ok((await resolveFeatureVideoSources(buildFeatureSource("Create a quiz from "+bad),undefined,async()=>{calls++;return new Response(captions)})).error);assert.equal(calls,0);
  }
  const fake=await resolveFeatureVideoSources(input,undefined,async()=>new Response("some web metadata",{headers:{"content-type":"text/plain"}}));assert.ok(fake.error);
});

test("explicit pasted quiz text is exact evidence, ordinary topic is not",()=>{
 const excerpt="Клетка содержит ядро. Код образца: API-23.";
 for(const question of ["Создай тест по этому тексту:\n"+excerpt,"Сделай тест\nМатериал: "+excerpt,"Make a quiz from this text: "+excerpt]){const result=buildFeatureSource(question);assert.equal(result.error,undefined);assert.equal(result.sources.length,1);assert.equal(result.sources[0].text,excerpt);assert.ok(!result.question.includes(excerpt));}
 assert.equal(buildFeatureSource("Создай тест по теме: ядро клетки").sources.length,0);assert.ok(buildFeatureSource("Создай тест по этому тексту:").error);
});
