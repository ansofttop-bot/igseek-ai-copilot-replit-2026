import {test} from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import {
 parseDocumentAudit, validateAuditEvidence, auditSections, buildAuditDocx, AUDIT_DOCX_MIME
} from '../src/lib/document-audit.ts';

const contract='7. Компенсация: 100 руб. за каждый день просрочки.\n9. Поставщик подписывает акт <вручную> & без оговорок.';
const quote='7. Компенсация: 100 руб. за каждый день просрочки.';
const comparison='Коммерческая цена работ: 120 руб. за комплект.';
const bogus='Не существует: гарантия 9999 руб.';
const model={
 version:1,documentType:'contract',sourceCount:2,
 findings:[
  {category:'penalty',severity:'high',quote,source:2,interpretation:'Неустойка может быть несоразмерной.',revision:'Установить предел неустойки: [согласовать] руб.'},
  {category:'obligation',severity:'medium',quote:'9. Поставщик подписывает акт <вручную> & без оговорок.',interpretation:'Возникает риск принятия без замечаний.',revision:'Предусмотреть письменные замечания.'},
  {category:'risk',severity:'high',quote:bogus,source:1,interpretation:'Гарантия существует.',revision:'Передать 9999 руб.'},
  {category:'estimate',severity:'medium',quote,interpretation:'Рыночная цена 999 руб.',revision:'Стоимость должна составлять 1000 руб.'},
  {category:'dispute',severity:'low',quote:null,interpretation:'Неполный документ',revision:null},
 ],
 marketQuotes:[{quote,source:1},{quote:comparison,source:2},{quote:bogus,source:2}],
};
test('parser bounded, clean and rejects malformed/crafted input',()=>{
 assert.ok(parseDocumentAudit(JSON.stringify(model)));
 assert.equal(parseDocumentAudit('not json'),null);
 assert.equal(parseDocumentAudit('x'.repeat(96001)),null);
 assert.equal(parseDocumentAudit({...model,version:2}),null);
 assert.equal(parseDocumentAudit({...model,findings:Array(25).fill(model.findings[0])}),null);
 assert.equal(parseDocumentAudit({...model,marketQuotes:Array(9).fill(model.marketQuotes[0])}),null);
 for(const quote of ['short','x'.repeat(1201),'control\u0000characters','alone surrogate\uD800','untrusted \u202d bidi marker']){
   assert.equal(parseDocumentAudit({...model,findings:[{...model.findings[0],quote}]}),null);
 }
 const clean=parseDocumentAudit(JSON.parse(JSON.stringify(model).replace('"version":1','"__proto__":{"bad":true},"version":1')));
 assert.equal(Object.hasOwn(clean,'__proto__'),false);
 assert.equal({}.bad,undefined);
});
test('exact source binding, no unsupported assertion/revision, no invented numeric value',()=>{
 const raw=parseDocumentAudit(model);
 const audited=validateAuditEvidence(raw,[contract,comparison],[2]);
 assert.equal(audited.findings[0].source,1,'model-supplied index is ignored');
 const parts=auditSections(audited);
 assert.equal(parts.checked.length,3);
 assert.deepEqual(parts.unresolved,['risk','dispute']);
 const stripped=audited.findings.find(f=>f.category==='risk');
 assert.equal(stripped.quote,null);assert.equal(stripped.interpretation,null);assert.equal(stripped.revision,null);
 const costs=audited.findings.find(f=>f.category==='estimate');
 assert.equal(costs.interpretation,null);assert.equal(costs.revision,null);
 assert.deepEqual(parts.market,[{source:2,quote:comparison}]);
 assert.equal(validateAuditEvidence(raw,[contract,comparison]).marketQuotes.length,0);
 assert.equal(validateAuditEvidence(raw,[contract,comparison],[0,9]).marketQuotes.length,0);
 assert.equal(validateAuditEvidence(raw,[contract.replace('100 руб.','100  руб.')]).findings[0].source,null,'no whitespace or OCR guess');
 assert.equal(validateAuditEvidence(raw,[]).findings.every(f=>!f.source&&!f.quote),true);
 assert.deepEqual(parseDocumentAudit(JSON.stringify(audited)),audited);
});
test('actual zipped Word document: real readable document and safe text only',async()=>{
 const audit=validateAuditEvidence(parseDocumentAudit(model),[contract,comparison],[2]);
 audit.findings[0].revision='Согласовать <лимит> & условия.\nБез изменений\tдо подписания.';
 const blob=await buildAuditDocx(audit,true);
 assert.equal(blob.type,AUDIT_DOCX_MIME);
 const bytes=Buffer.from(await blob.arrayBuffer());
 assert.equal(bytes.subarray(0,4).toString('hex'),'504b0304');
 const archive=await JSZip.loadAsync(bytes);
 for(const path of ['[Content_Types].xml','_rels/.rels','word/document.xml','word/styles.xml','word/_rels/document.xml.rels'])assert.ok(archive.file(path),path);
 const xml=await archive.file('word/document.xml').async('string');
 assert.match(xml,/<w:tbl>/);assert.match(xml,/&lt;вручную&gt; &amp;/);assert.match(xml,/&lt;лимит&gt; &amp;/);assert.match(xml,/<w:tab\/>/);assert.match(xml,/<w:br\/>/);
 assert.equal(xml.includes(bogus),false);assert.equal(xml.includes('1000 руб.'),false);assert.equal(xml.includes('999 руб.'),false);
 assert.equal(Object.keys(archive.files).some(p=>p.endsWith('.bin')||p.includes('vba')),false);
 for(const rel of ['_rels/.rels','word/_rels/document.xml.rels'])assert.equal((await archive.file(rel).async('string')).includes('TargetMode="External"'),false);
 const plain=(await mammoth.extractRawText({buffer:bytes})).value;
 assert.match(plain,/Проект протокола разногласий/);
 assert.match(plain,/не заменяет профильного юриста/);
 assert.ok(plain.includes(quote));assert.ok(plain.includes(comparison));
 assert.match(plain,/Согласовать <лимит> & условия\./);
 assert.match(plain,/Предположение ИИ/);
 assert.match(plain,/Вопросы для дополнительной проверки/);
});
