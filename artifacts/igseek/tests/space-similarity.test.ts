import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { findSpaceSimilarities, SPACE_SIMILARITY_CANDIDATES, type SimilarityInput } from "../src/lib/space-similarity.ts";

const chat=(body:string,title="Полярный архив",description=""):SimilarityInput=>({title,description,snapshot:{kind:"chat",messages:[{role:"user",content:body}]}});
const app=(html:string,title="Demo"):SimilarityInput=>({title,snapshot:{kind:"app",html}});
const original=chat("Капитан нашёл дневник штурмана в заброшенном маяке. На полях нарисована карта подземной реки, которая приводит к старому архиву портового города.");
const match=(v:SimilarityInput,c:SimilarityInput)=>findSpaceSimilarities(v,[{...c,id:"public-listing"}]);

test("identical detailed snapshot: title rename does not remove origin signal, output does not leak content", async()=>{
  const results=await match({...original,title:"Другое имя"},original);
  assert.deepEqual(results,[{id:"public-listing",score:1,reasons:["exact_content"]}]);
});
test("edited Cyrillic story, punctuation, case, small additions",async()=>{
  const edited=chat("КАПИТАН нашел дневник штурмана в заброшенном маяке! На полях нарисована карта подземной реки, которая приводит к старому архиву портового города. Разгадка спрятана в переплёте.");
  const [hit]=await match(edited,original);
  assert.equal(hit.id,"public-listing");assert.ok(hit.score>.75);assert.ok(hit.reasons.includes("similar_text")); assert.ok(hit.reasons.includes("similar_title"));assert.ok(!hit.reasons.includes("exact_content"));
});
test("similar title and promotional description alone do not match unrelated content",async()=>{
  const description="A distinctive geometric seascape rendered in azure and copper paint with tiny tiled outlines.";
  const unrelated=chat("Улучшить точность прогнозирования осадков помогли данные с метеорадара и наблюдения синоптиков.",original.title,description);
  assert.deepEqual(await match(unrelated,{...original,description}),[]);
});
test("short, boilerplate and identical low-information title/phrases ignored",async()=>{
  const s=chat("Привет! Как мне создать новый чат? Спасибо");
  assert.deepEqual(await match(s,s),[]);
  assert.deepEqual(await match(app("<main><button>Start</button></main>"),app("<main><button>Start</button></main>")),[]);
});
test("English stems and re-ordered detail are recognizable without exact metadata",async()=>{
  const a=chat("The abandoned signal tower mapped drowned courtyards with chalk markings. Lantern keepers recorded each echo beside the river.");
  const b=chat("The lantern keepers recorded each echo beside the river. An abandoned signal tower mapped drowned courtyards with chalk markings.");
  assert.ok((await match(a,b))[0]?.reasons.includes("similar_text"));
});
test("bilingual concept overlap requires support from sequence and words, not topic alone",async()=>{
  const a=chat("Amber obsidian compass captain map archive letter lantern courtyard zephyr midnight lighthouse");
  const b=chat("Amber obsidian compass капитан карта архив письмо lantern courtyard zephyr midnight маяк");
  assert.ok((await match(a,b))[0]?.reasons.includes("similar_text"));
  assert.deepEqual(await match(chat("Шторм, маяк, капитан"),chat("Storm lighthouse captain")),[]);
});
test("distinctive application functions/IDs survive a presentation rewrite", async()=>{
  const funcs=["buildDewCalendar","calculateHarvestWindow","mergeFieldObservations","predictBloomDay","sortPollinatorVisits","flagFrostPocket"];
  const mk=(names:string[],caption:string)=>app('<head><script>'+names.map(s=>'function '+s+'(x){return x<12;}').join(';')+'</script></head><main>'+caption+'</main>');
  const results=await match(mk(funcs.slice(1).reverse(),"Садовник"),mk(funcs,"Bloom studio"));
  assert.deepEqual(results[0].reasons,["similar_features"]);
  assert.deepEqual(await match(mk(["main","init","render","update","onClick"],"Click"),mk(["main","init","render","update","onClick"],"Tap")),[]);
});
test("no cross-kind linkage; shortlist and disclosure volume bounded; stable dedup",async()=>{
  const refs=Array.from({length:SPACE_SIMILARITY_CANDIDATES},(_,i)=>({...original,id:String(i).padStart(2,"0")}));
  assert.deepEqual((await findSpaceSimilarities(original,[...refs,refs[1]])).map(m=>m.id),["00","01","02"]);
  assert.deepEqual(await findSpaceSimilarities(original,[...refs.map(v=>({...v,...chat("Hey")})),{...original,id:"outside-cap"}]),[]);
  assert.equal((await findSpaceSimilarities(original,[refs[0],refs[0]])).length,1);
  assert.deepEqual(await match(original,app("<div>Hello</div>",original.title)),[]);
});

// Valid, uncompressed-layout-distinct RGBA PNG fixtures, with settings chosen independently
// from the production feature extraction. PNG generation is confined to tests.
function png(w:number,pattern:(x:number,y:number)=>[number,number,number],opts:{level?:number,filter?:number}={}):SimilarityInput {
  const block=(name:string,data:Buffer)=>{
    const b=Buffer.alloc(data.length+12);b.writeUInt32BE(data.length);b.write(name,4);data.copy(b,8);
    let crc=0xffffffff;
    for(const n of b.subarray(4,b.length-4)){crc^=n;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;}
    b.writeUInt32BE((crc^0xffffffff)>>>0,b.length-4);return b;
  };
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(w,4);ihdr[8]=8;ihdr[9]=6;
  const raw=Buffer.alloc((w*4+1)*w),filter=opts.filter??0;
  let prev=Buffer.alloc(w*4);for(let y=0;y<w;y++){
    const row=Buffer.alloc(w*4);for(let x=0;x<w;x++){row.set([...pattern(x/w,y/w),255],x*4);}
    raw[y*(w*4+1)]=filter;
    for(let i=0;i<row.length;i++)raw[y*(w*4+1)+1+i]=(row[i]-(filter===1?(i>=4?row[i-4]:0):filter===2?prev[i]:0))&255;
    prev=row;
  }
  const bytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),block("IHDR",ihdr),block("IDAT",deflateSync(raw,{level:opts.level??7})),block("IEND",Buffer.alloc(0))]);
  return {title:"Image",snapshot:{kind:"image",dataUrl:"data:image/png;base64,"+bytes.toString("base64")}};
}
const mosaic=(x:number,y:number):[number,number,number]=>[Math.floor(x*8)%2?220:55,Math.floor(y*4)%2?95:170,x>y?185:38];
test("exact raster and resized, differently filtered and re-encoded PNG use distinct reasons",async()=>{
  const a=png(32,mosaic),b=png(64,mosaic,{level:1,filter:1}),c=png(64,mosaic,{filter:2});
  assert.deepEqual((await match(a,a))[0].reasons,["exact_content"]);
  for(const other of [b,c])assert.deepEqual((await match(a,other))[0].reasons,["similar_image"]);
});
test("solid-color visual coincidences, unrelated shapes and broken PNGs do not qualify",async()=>{
  assert.deepEqual(await match(png(32,()=>[100,52,10]),png(32,()=>[101,53,11])),[]);
  assert.deepEqual(await match(png(32,mosaic),png(32,(x,y)=>mosaic(1-y,1-x))),[]);
  const broken:SimilarityInput={title:"bad",snapshot:{kind:"image",dataUrl:"data:image/png;base64,"+Buffer.from("not actually a raster image").toString("base64")}};
  assert.deepEqual(await match(broken,png(32,mosaic)),[]);
});
