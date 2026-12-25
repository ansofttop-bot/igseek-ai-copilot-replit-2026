// Actual ordinary Chat UI. The web_image event is a local provider-outage fixture;
// no external photo search, model, credentials or user data is used.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,
    args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();});

for(const item of [
  {name:"Commons outage",query:"the Eiffel Tower & Seine from Wikimedia Commons",unavailable:true,ru:false,host:"commons.wikimedia.org",
    path:"/wiki/Special:MediaSearch",search:"the Eiffel Tower & Seine",label:"Open image search · Wikimedia Commons"},
  {name:"Russian Commons no match",query:"Эйфелева башня с Викисклада",unavailable:false,ru:true,host:"commons.wikimedia.org",
    path:"/wiki/Special:MediaSearch",search:"Эйфелева башня",label:"Открыть поиск картинок · Wikimedia Commons"},
  {name:"Wikipedia outage",query:"the Eiffel Tower on Wikipedia",unavailable:true,ru:false,host:"en.wikipedia.org",
    path:"/wiki/Special:Search",search:"the Eiffel Tower",label:"Search · Wikipedia"},
  {name:"Russian Wikipedia no match",query:"Кот + дом в Википедии",unavailable:false,ru:true,host:"ru.wikipedia.org",
    path:"/wiki/Special:Search",search:"Кот + дом",label:"Поиск · Wikipedia"},
  {name:"unscoped fallback",query:"fox & owl",unavailable:false,ru:false,host:"www.google.com",path:"/search",search:"fox & owl",label:"Open image search"},
  {name:"successful Commons result",query:"Eiffel Tower from Wikimedia Commons",unavailable:false,ru:false,success:true},
]){
  test(item.name+": only manual source-preserving link, never automatic retry or a fake result",async t=>{
    const ctx=await browser.newContext({locale:item.ru?"ru-RU":"en-US",viewport:{width:360,height:720},hasTouch:true,isMobile:true,serviceWorkers:"block",reducedMotion:"reduce"});
    t.after(()=>ctx.close());
    await ctx.addInitScript(ru=>{
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_photo_fixture",email:"photo@example.invalid",displayName:"Photos",token:"fixture"}));
      localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
      localStorage.setItem("igseek:lang",ru?"ru":"en");
    },item.ru);
    const page=await ctx.newPage(),outbound=[],errors=[];let calls=0,fixtureImages=0;
    const fixtureUrl="https://upload.wikimedia.org/wikipedia/commons/local-test-photo.png";
    // Only the synthetic success case may load this mocked raster.
    const fixturePng=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkmkAAAAASUVORK5CYII=","base64");
    page.on("pageerror",err=>errors.push(err.message));
    const sse=(event,data)=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n";
    await ctx.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(item.success && url.href===fixtureUrl){
        fixtureImages++;return route.fulfill({contentType:"image/png",body:fixturePng});
      }
      if(url.origin!==origin){
        if(/(?:wikimedia|wikipedia)\.org$/.test(url.hostname)||url.hostname==="www.google.com"&&url.pathname==="/search")outbound.push(url.href);
        return route.abort();
      }
      if(url.pathname==="/api/chat"){
        calls++;
        return route.fulfill({contentType:"text/event-stream",body:
          sse("web_image",{id:"photo-fixture",query:item.query,images:item.success?[{title:"Verified fixture",url:fixtureUrl,thumbnail:fixtureUrl,source:"commons.wikimedia.org"}]:[],unavailable:item.unavailable})+
          sse("delta",item.ru?"Проверка поиска.":"Search status.")+sse("done",1)});
      }
      if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
      return route.continue();
    });
    await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90_000});
    const input=page.getByRole("textbox",{name:item.ru?"Текст сообщения":"Message text",exact:true});
    await input.fill(item.ru?"Покажи реальное фото.":"Find a real photo.");
    await page.getByRole("button",{name:item.ru?"Отправить":"Send",exact:true}).click();
    if(item.success){
      const tile=page.getByRole("button",{name:"Verified fixture",exact:true});
      await tile.waitFor({timeout:25_000});
      await page.waitForFunction(()=>{const img=document.querySelector('img[alt="Verified fixture"]');return !!img?.naturalWidth;});
      assert.equal(await tile.getByText("commons.wikimedia.org",{exact:true}).count(),1);
      assert.equal(await page.getByRole("link",{name:/Open image search|Search · Wikipedia/}).count(),0);
      assert.equal(fixtureImages,1);
      assert.equal(calls,1);assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
      return;
    }
    const status=item.unavailable
      ? (item.ru?"Поиск изображений временно недоступен":"Image search unavailable")
      : (item.ru?"Изображения не найдены":"No images found");
    const card=page.locator("section").filter({has:page.getByText(status+" · "+item.query,{exact:true})});
    await card.waitFor({timeout:25_000});
    const link=card.getByRole("link");
    assert.equal(await link.count(),1);
    const url=new URL(await link.getAttribute("href"));
    assert.equal(url.hostname,item.host,"Manual fallback must keep the requested source");
    assert.equal(url.pathname,item.path);
    assert.equal(url.searchParams.get(item.host==="www.google.com"?"q":"search"),item.search);
    if(item.host==="commons.wikimedia.org")assert.equal(url.searchParams.get("type"),"image");
    if(item.host==="www.google.com")assert.equal(url.searchParams.get("tbm"),"isch");
    assert.equal(await link.innerText(),item.label);
    assert.equal(await link.getAttribute("target"),"_blank");
    assert.match(await link.getAttribute("rel"),/noopener/);
    assert.match(await link.getAttribute("rel"),/noreferrer/);
    assert.equal(await card.locator("img").count(),0);
    assert.deepEqual(errors,[]);assert.equal(calls,1);assert.deepEqual(outbound,[]);
  });
}
