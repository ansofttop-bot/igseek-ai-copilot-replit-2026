import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { parseDocumentEditor, buildDocumentEditorDocx, validateDocumentExport, blankDocumentMetadata, DOCUMENT_STARTER_FORMAT } from "../src/lib/document-editor.ts";

const source="Пчёлы важны. Пчёлы важны. Нужен вывод.\nИванов А. Книга. 2020.";
const model={title:"Пчёлы & растения",findings:[{kind:"clarity",quote:"Пчёлы важны. Пчёлы важны.",comment:"Повтор.",rephrase:"Пчёлы важны."}],sections:[{heading:"Введение",paragraphs:["Пчёлы важны.","Нужен вывод."]}],references:[{citation:"Иванов А. Книга. 2020.",quote:"Иванов А. Книга. 2020."}],missing:["Указать источник утверждения."]};
test("canonical source is supplied by server, original not normalized, canonical artifact round-trips",()=>{
  const artifact=parseDocumentEditor(model,source);assert.ok(artifact);assert.equal(artifact.source,source);
  assert.deepEqual(parseDocumentEditor(JSON.stringify(artifact)),artifact);
  assert.equal(parseDocumentEditor(model),null);
  assert.equal(parseDocumentEditor({...model,source:"invented"},source),null);
  assert.equal(parseDocumentEditor(model,source.replace("Иванов","Петров")),null);
  assert.deepEqual(parseDocumentEditor({...model,findings:[],references:[]},source)?.references,[]);
});
test("reject hallucinated quote, bibliography, new link, unbounded structures and controls",()=>{
  for(const change of [
    {...model,findings:[{...model.findings[0],quote:"Выдуманная цитата"}]},
    {...model,findings:[{...model.findings[0],kind:"anything"}]},
    {...model,references:[{citation:"Выдуманная книга",quote:model.references[0].quote}]},
    {...model,sections:[{heading:"x",paragraphs:["Новый URL https://fake.example"]}]},
    {...model,missing:["https://fake.example"]},
    {...model,sections:Array.from({length:19},()=>model.sections[0])},
    {...model,title:"\u0000title"},
    {...model,title:"\udc00"},
    {...model,title:"\u202eопасно"},
    {...model,extra:"unexpected"},
  ])assert.equal(parseDocumentEditor(change,source),null);
  assert.equal(parseDocumentEditor(model,source+"x".repeat(24001)),null);
  assert.equal(parseDocumentEditor("x".repeat(100001),source),null);
  assert.equal(parseDocumentEditor({},source),null);
});
const fixture=()=>({metadata:{...blankDocumentMetadata(model.title),author:"Автор <A & B>",institution:"Школа",city:"",year:""},format:{...DOCUMENT_STARTER_FORMAT},references:model.references.map(x=>x.citation),sections:model.sections,ru:true});
test("DOCX: valid ZIP, cover + source body + bibliography, real twip margins and font, safe XML escaping",async()=>{
  const data=fixture();
  const bytes=await buildDocumentEditorDocx(data);assert.equal(Buffer.from(bytes).subarray(0,4).toString("hex"),"504b0304");
  const zip=await JSZip.loadAsync(bytes);
  const keys=Object.keys(zip.files).filter(x=>!zip.files[x].dir).sort();
  assert.deepEqual(keys,["[Content_Types].xml","_rels/.rels","word/_rels/document.xml.rels","word/document.xml","word/footer1.xml","word/styles.xml"].sort());
  const doc=await zip.file("word/document.xml").async("text"),styles=await zip.file("word/styles.xml").async("text"),rels=await zip.file("word/_rels/document.xml.rels").async("text");
  assert.match(doc,/Автор: Автор &lt;A &amp; B&gt;/);assert.match(doc,/Пчёлы &amp; растения/);assert.match(doc,/w:type="page"/);
  assert.match(doc,/Список литературы/);assert.match(doc,/Иванов А\. Книга\. 2020\./);
  assert.match(doc,/Город \/ год: ____________________/);
  assert.match(doc,/w:pgSz w:w="11906" w:h="16838"/);
  assert.match(doc,/w:top="1134" w:right="850" w:bottom="1134" w:left="1701"/);
  assert.match(doc,/w:titlePg/);
  assert.match(styles,/Times New Roman/);assert.match(styles,/w:sz w:val="28"/);assert.match(styles,/w:line="360"/);assert.match(styles,/w:firstLine="709"/);
  assert.match(await zip.file("word/footer1.xml").async("text"),/ PAGE /);assert.doesNotMatch(rels,/TargetMode="External"/);assert.ok(!keys.some(k=>k.includes("vba")));
});
test("custom values and no fictitious bibliography",async()=>{
  const data=fixture();data.format={...data.format,profile:"custom",requirement:"My course handbook, section 2",size:12,font:"Arial",lineSpacing:2,leftMm:25};
  data.references=[];const zip=await JSZip.loadAsync(await buildDocumentEditorDocx(data));const doc=await zip.file("word/document.xml").async("text"),styles=await zip.file("word/styles.xml").async("text");
  assert.match(styles,/Arial/);assert.match(styles,/w:sz w:val="24"/);assert.match(styles,/w:line="480"/);assert.match(doc,/w:left="1417"/);assert.match(doc,/Список источников не предоставлен/);
  assert.ok(!validateDocumentExport({...data,format:{...data.format,requirement:" "}}));
  assert.ok(!validateDocumentExport({...data,format:{...data.format,leftMm:-1}}));
  await assert.rejects(buildDocumentEditorDocx({...data,format:{...data.format,profile:"starter"}}));
});
