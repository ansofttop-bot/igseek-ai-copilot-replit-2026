import test from 'node:test';
import assert from 'node:assert/strict';
import {splitSlides,canExport,LIMIT} from '../../src/components/assistant/deck/deck-model.mjs';
import {makePptx} from '../../src/components/assistant/deck/deck-pptx.mjs';
import JSZip from 'jszip';
const txt=text=>({kind:'text',text}),heading=text=>({kind:'heading',text});
test('instructions, links, literal XML and Unicode are text, two real native text shapes',async()=>{
 const slides=splitSlides([heading('Тема & <Мир>'),txt('Нажмите https://example.org/ <a:x/> 😀'),heading('Далее'),txt('222')]);
 const bytes=await makePptx(slides);assert.equal(Buffer.from(bytes.slice(0,4)).toString('hex'),'504b0304');
 const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
 const s=await zip.file('ppt/slides/slide1.xml').async('string');
 assert.match(s,/Тема &amp; &lt;Мир&gt;/);assert.match(s,/&lt;a:x\/&gt; 😀/);
 assert.equal(Object.keys(zip.files).filter(p=>/^ppt\/slides\/slide\d+.xml$/.test(p)).length,2);
 for(const p of Object.keys(zip.files)){assert.ok(!/macro|embedding|vba|media|external/i.test(p));if(p.endsWith('.rels'))assert.ok(!/TargetMode="External"|example.org/.test(await zip.file(p).async('string')));}
});
test('hard wrapping without losing UTF16 pair or a word',()=>{
 const t='ж'.repeat(479)+'😀'+'Z'.repeat(530);const slides=splitSlides([txt(t)]);
 assert.equal(slides.map(s=>s.body).join(''),t);assert.ok(canExport(slides));assert.equal(slides.length,3);
});
test('paragraph continuation stays within height and no material is dropped',()=>{
 const lines=Array.from({length:22},(_,i)=>'word'+i);const slides=splitSlides([heading('Section'),...lines.map(txt)],true);
 assert.equal(slides.length,3);assert.ok(slides.every(s=>s.title==='Section'));assert.deepEqual(slides.flatMap(s=>s.body.split('\n')),lines);
});
test('long heading treated as content, adjacent short headings retained',()=>{let h='title'.repeat(25);let slides=splitSlides([heading('A'),heading('B'),heading(h)],true);assert.deepEqual(slides,[{title:'A',body:''},{title:'B',body:h}]);});
test('fail whole overlength source or >16 slides instead of truncating',()=>{
 for(const data of [[txt('a'.repeat(LIMIT.source+1))], Array.from({length:17},(_,i)=>heading('h'+i))])assert.throws(()=>splitSlides(data),RangeError);
});
test('empty or invalid XML input rejected; edits must be valid',async()=>{
 assert.throws(()=>splitSlides([]));for(const bad of ['a\0b','\ud800','\uffff'])assert.throws(()=>splitSlides([txt(bad)]));
 for(const s of [[{title:'',body:'x'}],[{title:'A\nB',body:'x'}],[{title:'x',body:'a\n'.repeat(8)}],[{title:'a',body:'x'.repeat(481)}],[]]){assert.equal(canExport(s),false);await assert.rejects(makePptx(s));}
});
