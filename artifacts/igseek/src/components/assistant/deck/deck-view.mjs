import {LIMIT,splitSlides,readVisibleBlocks,canExport} from './deck-model.mjs';
import {PPTX_MIME,makePptx} from './deck-pptx.mjs';
const panelClass='my-2 w-full min-w-0 max-w-xl rounded-2xl border border-border bg-surface p-3 text-sm text-foreground';
const buttonClass='min-h-10 rounded-lg border border-border px-3 py-1 text-sm disabled:opacity-50';
const fieldClass='mt-1 block w-full min-w-0 rounded-lg border border-border bg-transparent p-2 text-base text-foreground';
/** A single in-memory editor. Return disposer; never replace the original reply. */
export function mountDeck(host,prose,en,close) {
 const t=(ru,eng)=>en?eng:ru;
 let slides=splitSlides(readVisibleBlocks(prose),en),at=0,revision=0,url=null,alive=true,building=false;
 const el=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label)n.textContent=label;return n;};
 const section=el('section',panelClass);const caption=t('Мастер слайдов','Slide studio');section.setAttribute('aria-label',caption);
 const heading=el('h3','text-lg font-semibold',caption),intro=el('p','my-1 text-sm text-muted-foreground',t('Текст этого ответа разбит на слайды. Исправьте текст или порядок и скачайте PowerPoint. Черновик хранится только до закрытия.','The text of this reply is split into slides. Edit the text or order and download a PowerPoint. This draft lasts only until you close it.'));
 const bar=el('div','my-2 flex flex-wrap items-end gap-2'),which=el('select',fieldClass);const picker=el('label','min-w-0 flex-1',t('Слайд','Slide'));picker.append(which);
 const label=(title,field)=>{const l=el('label','my-2 block',title);l.append(field);return l;};
 const ti=el('input',fieldClass),bo=el('textarea',fieldClass);ti.type='text';ti.maxLength=LIMIT.title;bo.maxLength=LIMIT.body;bo.rows=5;
 const controls=el('div','flex flex-wrap gap-2'),footer=el('div','mt-3 flex flex-wrap gap-2'),status=el('p','mt-2 text-xs text-muted-foreground');status.setAttribute('role','status');
 const btn=(name,handler,where)=>{const b=el('button',buttonClass,name);b.type='button';b.addEventListener('click',handler);where.append(b);return b;};
 const clearFile=()=>{revision++;building=false;if(url){URL.revokeObjectURL(url);url=null;}download.hidden=true;download.removeAttribute('href');status.textContent='';};
 const validControls=()=>{const valid=canExport(slides);prepare.disabled=building||!valid;prev.disabled=at===0;next.disabled=at===slides.length-1;add.disabled=slides.length>=LIMIT.slides;remove.disabled=slides.length===1;
 if(!valid)status.textContent=t('Нужен заголовок; максимум 8 строк основного текста на слайде.','Each slide needs a title. Use no more than eight lines of body text per slide.');};
 const redraw=()=>{which.replaceChildren();slides.forEach((s,i)=>{const o=el('option',null,(i+1)+' / '+slides.length+' · '+s.title.slice(0,40));o.value=''+i;which.append(o);});which.value=''+at;ti.value=slides[at].title;bo.value=slides[at].body;validControls();};
 const step=direction=>{if(at+direction<0||at+direction>=slides.length)return;clearFile();[slides[at],slides[at+direction]]=[slides[at+direction],slides[at]];at+=direction;redraw();which.focus();};
 const prev=btn(t('Сдвинуть раньше','Move earlier'),()=>step(-1),controls),next=btn(t('Сдвинуть позже','Move later'),()=>step(1),controls);
 const add=btn(t('Добавить слайд','Add slide'),()=>{if(slides.length>=LIMIT.slides)return;clearFile();slides.splice(++at,0,{title:t('Новый слайд','New slide'),body:''});redraw();ti.focus();ti.select();},controls);
 const remove=btn(t('Удалить слайд','Remove slide'),()=>{if(slides.length<=1)return;clearFile();slides.splice(at,1);at=Math.min(at,slides.length-1);redraw();which.focus();},controls);
 const prepare=btn(t('Подготовить .pptx','Prepare .pptx'),async()=>{
   if(!alive||building||!canExport(slides))return;
   clearFile();building=true;const mine=revision;validControls();status.textContent=t('Собираю файл…','Building file…');
   try{
    const bytes=await makePptx(slides.map(s=>({...s})));
    if(!alive||revision!==mine)return;
    url=URL.createObjectURL(new Blob([bytes],{type:PPTX_MIME}));download.href=url;download.download='IGseek-slides.pptx';download.hidden=false;
    status.textContent=t('Файл готов: ','File ready: ')+slides.length+t(' слайд(ов). Нажмите «Скачать».',' slide(s). Select Download.');
   }catch{if(alive&&mine===revision) status.textContent=t('Не удалось собрать файл. Черновик сохранён в этой панели.','Could not build the file. Your draft is still in this panel.');}
   finally{if(alive&&mine===revision){building=false;validControls();}}
 },footer);
 const download=el('a',buttonClass,t('Скачать .pptx','Download .pptx'));download.hidden=true;footer.append(download);
 const closed=btn(t('Закрыть черновик','Close draft'),close,footer);closed.title=t('Закрыть без сохранения','Close without saving');
 which.addEventListener('change',()=>{at=Number(which.value);redraw();});
 const edited=()=>{clearFile();slides[at]={title:ti.value,body:bo.value};which.options[at].textContent=(at+1)+' / '+slides.length+' · '+ti.value.slice(0,40);validControls();};
 ti.addEventListener('input',edited);bo.addEventListener('input',edited);
 bar.append(picker);section.append(heading,intro,bar,label(t('Заголовок','Title'),ti),label(t('Текст','Body'),bo),controls,footer,status);host.replaceChildren(section);redraw();which.focus();
 return ()=>{alive=false;clearFile();slides=[];host.replaceChildren();};
}
