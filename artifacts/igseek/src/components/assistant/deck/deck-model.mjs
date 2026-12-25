/** Pure local state/format limits. Only this reply's *rendered* blocks reach the model. */
export const LIMIT = Object.freeze({slides:16,title:80,body:480,lines:8,source:10000});
export function validText(t) { return typeof t==='string' && !/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\ufffe\uffff]/u.test(t) && !/[\ud800-\udfff]/u.test(t); }
export function canExport(slides) {
  return Array.isArray(slides) && slides.length>0 && slides.length<=LIMIT.slides && slides.every(s=>s && validText(s.title) && !!s.title.trim() && s.title.length<=LIMIT.title && !/[\r\n]/.test(s.title) && validText(s.body) && s.body.length<=LIMIT.body && s.body.split(/\r\n?|\n/).length<=LIMIT.lines);
}
export function splitSlides(blocks,en=false) {
  const fail=()=>{throw new RangeError('reply-too-long')};
  if (!Array.isArray(blocks) || blocks.length>LIMIT.source) fail();
  let total=0,title='',body='',hasHeading=false;
  const slides=[], fallback=en?'Slide':'Слайд';
  function flush() {
    if (!hasHeading && !body) return;
    if (slides.length>=LIMIT.slides) fail();
    slides.push({title:title||fallback+' '+(slides.length+1),body}); body=''; hasHeading=false;
  }
  function line(text) {
    // Split only at word boundaries where possible. Do not cut a surrogate pair.
    let rest=text.trim();
    while(rest){
      let capacity=LIMIT.body-(body?body.length+1:0);
      if(capacity<24 || (body && body.split('\n').length>=LIMIT.lines)){flush();capacity=LIMIT.body;}
      let take=rest.length;
      if(take>capacity) {
        const sample=rest.slice(0,capacity+1), word=sample.lastIndexOf(' ');
        if(word>Math.min(24,capacity/3)) take=word;
        else if(body){flush();continue;}
        else take=capacity-(/[\ud800-\udbff]/.test(rest[capacity-1])?1:0);
      }
      const part=rest.slice(0,take).trim();
      if(part) body+=(body?'\n':'')+part;
      rest=rest.slice(take).trim();
      if(rest)flush();
    }
  }
  for(const block of blocks){
    if (!block || !['heading','text'].includes(block.kind) || !validText(block.text)) throw new TypeError('invalid-text');
    total+=block.text.length;if(total>LIMIT.source)fail();
    const s=block.text.trim(); if(!s)continue;
    if(block.kind==='heading' && s.length<=LIMIT.title && !/[\r\n]/.test(s)){
      flush();title=s;hasHeading=true;
    } else for(const l of s.split(/\r\n?|\n/))line(l);
  }
  flush(); if(!canExport(slides))throw new Error('no-visible-text');return slides;
}
// Read actual visible text, not markdown input, hidden reasoning, hrefs, images,
// clipboard controls, message metadata, attachment bodies or sibling messages.
export function readVisibleBlocks(prose) {
  if(!prose || !prose.isConnected)throw new Error('no-visible-text');
  let kind='text', chunk='',size=0,visited=0;
  const blocks=[];
  const flush=()=>{const text=chunk.replace(/[ \t]+/g,' ').trim();if(text)blocks.push({kind,text});chunk='';};
  const walk=(n,depth)=>{
    if(depth>70 || ++visited>12000)throw new RangeError('reply-too-long');
    if(n.nodeType===3){const t=n.nodeValue||'';size+=t.length;if(size>LIMIT.source)throw new RangeError('reply-too-long');chunk+=t;return;}
    if(n.nodeType!==1)return;
    const tag=n.tagName;
    if(n.matches('button,input,textarea,select,script,style,svg,math,annotation,canvas,iframe,[hidden],[inert],[aria-hidden="true"],.sr-only,.katex-mathml'))return;
    const cs=getComputedStyle(n); if(cs.display==='none'||cs.visibility==='hidden'||cs.visibility==='collapse'||cs.opacity==='0')return;
    if(tag==='BR'){flush();return;}
    const heading=/^H[1-6]$/.test(tag), block=heading||['P','LI','TR','BLOCKQUOTE','PRE','DIV','UL','OL','TABLE','SECTION','FIGCAPTION'].includes(tag);
    const old=kind;if(block)flush();if(heading)kind='heading';
    if(tag==='TD'||tag==='TH')chunk+=(chunk?' | ':'');
    const standaloneStrong=tag==='P' && n.childElementCount===1 &&
      n.firstElementChild?.tagName==='STRONG' &&
      Array.from(n.childNodes).every(child=>child.nodeType===1 || child.nodeType===8 ||
        (child.nodeType===3 && !child.nodeValue?.trim()));
    const priorBlocks=blocks.length;
    for(const child of n.childNodes)walk(child,depth+1);
    // Models often emit explicit slide labels as a whole bold paragraph
    // instead of a Markdown heading. Ordinary bold or inline prose stays body.
    if(standaloneStrong && blocks.length===priorBlocks && /^(?:Slide|Слайд)\s+[1-9]\d{0,2}\s*[:–—-]\s*\S[^\r\n]*$/iu.test(chunk.trim()))kind='heading';
    if(block)flush();kind=old;
  };
  walk(prose,0);flush();return blocks;
}
