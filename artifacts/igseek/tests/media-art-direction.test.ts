import {test} from "node:test";
import assert from "node:assert/strict";
import {compactImagePrompt,imageArtDirection,videoArtDirection,reusesImageHistory} from "../src/lib/media-art-direction";
import {buildDeterministicCodeVideoSpec,renderCodeVideoStudioHtml} from "../src/lib/video-service";
import {generateImageWithOpenRouter} from "../src/lib/openrouter-image";

test("fresh images vary without overriding an explicit palette, medium, subject or exclusions",()=>{
  const text="Лиса на крыше";
  assert.notEqual(imageArtDirection(text,text,()=>0),imageArtDirection(text,text,()=>.9));
  for (const t of ["Акварельный зимний лес","Красный гоночный постер","Белый кот в стиле укиё-э","A cinematic image, no reds","An oil painting of a tower","Лиса в стиле Миядзаки","Абстракция #41a791"])
    assert.equal(imageArtDirection(t),t);
  assert.match(imageArtDirection("Фото рояля","Фото рояля",()=>.99),/photographic/i);
  assert.match(imageArtDirection("A photograph of a red panda in a forest"),/Optional art direction/);
  assert.match(imageArtDirection("Фото красной панды"),/Optional art direction/);
  assert.match(imageArtDirection("Лиса без красного"),/Optional art direction/);
  assert.equal(videoArtDirection("Видео про красную панду",()=>0).hardAccent,false);
  assert.notEqual(videoArtDirection("без монохрома",()=>0).name,"monochrome");
  assert.match(imageArtDirection("Кот в произвольном стиле"),/Optional art direction/);
  assert.equal(imageArtDirection("an owl, red neon lighting","Сова в стиле барокко"),"Сова в стиле барокко");
  assert.doesNotMatch(imageArtDirection("a red neon cyberpunk owl","Нарисуй сову",()=>.4),/red|neon|cyberpunk/);
  const long=compactImagePrompt(imageArtDirection("Пароход "+"корабль ".repeat(600)+"у причала",undefined,()=>.4));
  assert.ok(long.length<=1500);assert.match(long,/^Пароход/);assert.match(long,/у причала/);assert.match(long,/art direction/);
});
test("a fresh image command is not an edit of the previous picture",()=>{
  for (const text of ["/img нарисуй луну","Новая фотография гор","Остров с нуля","Сгенерируй фото без красного"])
    assert.equal(reusesImageHistory(text),false);
  for (const text of ["Лес в том же стиле","/img отредактируй фото","using the previous image","Сделай по предыдущему фото","/img сделай фон светлее"])
    assert.equal(reusesImageHistory(text),true);
});
test("generated direction reaches the official weak provider; an explicit request remains unchanged",async(t)=>{
  const oldToken=process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN,oldModel=process.env.IGSEEK_POLLINATIONS_FREE_MODEL;
  delete process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN;
  delete process.env.IGSEEK_POLLINATIONS_FREE_MODEL;
  t.after(()=>{if(oldToken===undefined)delete process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN;else process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN=oldToken;if(oldModel===undefined)delete process.env.IGSEEK_POLLINATIONS_FREE_MODEL;else process.env.IGSEEK_POLLINATIONS_FREE_MODEL=oldModel;});
  const prompts:string[]=[];
  t.mock.method(globalThis,"fetch",async(i:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(i)); assert.equal(url.host,"image.pollinations.ai");
    assert.equal(new Headers(init?.headers).has("authorization"),false);
    assert.equal(init?.redirect,"error");
    assert.equal(url.searchParams.get("width"),"768");assert.equal(url.searchParams.get("height"),"768");
    prompts.push(decodeURIComponent(url.pathname.slice("/prompt/".length)));
    return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAF0lEQVR4nGNMOSHHwMDAwMDAxAADCBYAJNYBUKTiHw4AAAAASUVORK5CYII=","base64"),{headers:{"Content-Type":"image/png","x-model-used":"sana","x-cache":"MISS"}});
  });
  const a=await generateImageWithOpenRouter({prompt:"Фото лодки",tier:"free"});
  await generateImageWithOpenRouter({prompt:"Постер в красном стиле",tier:"free"});
  assert.match(a.dataUrl,/^data:image\/png/);assert.match(prompts[0],/^Фото лодки/);assert.match(prompts[0],/art direction/);
  assert.equal(prompts[1],"Постер в красном стиле");
});
test("video scene art direction varies; rendered spec remains stable, preserves explicit red and custom JSON",()=>{
  const directions=[0,.17,.33,.52,.71,.85,.99].map(seed=>videoArtDirection("Море на рассвете",()=>seed));
  assert.ok(new Set(directions.map(d=>d.accent)).size>=6);
  assert.ok(new Set(directions.map(d=>d.motion)).size>=3);
  assert.notEqual(videoArtDirection("без красного",()=>0).accent,"#d13242");
  for (const [brief,accent] of [["Афиша в красном стиле","#d13242"],["Use #138ea1","#138ea1"],["monochrome film","#b9b9b9"]]){
    const spec=buildDeterministicCodeVideoSpec(brief,8,videoArtDirection(brief,()=>.4));
    assert.equal(spec.accent,accent);assert.ok(spec.scenes.every(s=>s.accent===accent));
    const input=Buffer.from(JSON.stringify(spec)).toString("base64url");
    const html=renderCodeVideoStudioHtml(input);
    assert.deepEqual(JSON.parse(html.match(/let SPEC = (.*);\n/)![1]),spec);
    assert.equal(html,renderCodeVideoStudioHtml(input));
  }
});
test("an English tool translation is not discarded in favor of an untranslated Russian prompt",async(t)=>{
  const urls:string[]=[];
  t.mock.method(globalThis,"fetch",async(i:RequestInfo|URL)=>{
    const u=new URL(String(i));assert.equal(u.host,"image.pollinations.ai");
    urls.push(decodeURIComponent(u.pathname.split("/prompt/")[1]));
    return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAF0lEQVR4nGNMOSHHwMDAwMDAxAADCBYAJNYBUKTiHw4AAAAASUVORK5CYII=","base64"),{headers:{"x-model-used":"sana"}});
  });
  await generateImageWithOpenRouter({prompt:"A single bright blue triangle on a plain white background",instruction:"Сгенерируй ярко-синий треугольник на белом фоне",tier:"free"});
  assert.deepEqual(urls,["A single bright blue triangle on a plain white background"]);
});
