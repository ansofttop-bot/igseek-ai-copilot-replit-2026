// Real Assistant source dialog + composer; provider mocked, no credentials or private data.
import assert from "node:assert/strict";
import {test,after,before} from "node:test";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {createServer,preview} from "vite";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin=process.env.IGSEEK_E2E_ORIGIN;
before(async()=>{
  if(!origin){const config={root,configFile:root+"vite.config.ts",logLevel:"error"};
    if(process.env.IGSEEK_E2E_DIST)server=await preview({...config,build:{outDir:process.env.IGSEEK_E2E_DIST},preview:{host:"127.0.0.1",port:0}});
    else {server=await createServer({...config,server:{host:"127.0.0.1",port:0,hmr:false}});await server.listen();}
    origin="http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();if(server?.close)await server.close();else server?.httpServer.close();});
// Minimal PDF with a genuine embedded text layer and correct xref offsets.
function pdf(){
  const p="BT /F1 14 Tf 40 700 Td (Source fixture: meiosis produces four cells.) Tj ET";
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length "+p.length+" >>\nstream\n"+p+"\nendstream"];
  let text="%PDF-1.4\n";const offsets=[];
  objects.forEach((v,i)=>{offsets.push(text.length);text+=(i+1)+" 0 obj\n"+v+"\nendobj\n";});
  const xref=text.length;text+="xref\n0 6\n0000000000 65535 f \n"+offsets.map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return Buffer.from(text);
}
test("Assistant: read real PDF and use visible photo as bounded one-turn quiz attachment",async t=>{
  const ctx=await browser.newContext({locale:"en-US",viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:"block",reducedMotion:"reduce"});t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_source_quiz",email:"qa@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");
  });
  const evidence="Source fixture: meiosis produces four cells.";
  const bank={title:"Meiosis review",questions:[1,2,3].map(d=>({
    topic:"Meiosis",difficulty:d,question:["How many cells does meiosis produce?","After meiosis, count the resulting cells.","One cell completes meiosis; how many products result?"][d-1],
    options:["Two","Four","Three"],correctIndex:1,explanation:evidence,evidence,
    followUp:{question:["How many daughter cells form at the end?","Choose the resulting cell count for meiosis.","One meiosis event finishes: count its products."][d-1],options:["Four","Three","Two"],correctIndex:0,explanation:evidence,evidence}
  }))};
  const frame=(event,data)=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n";
  const calls=[];
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat"){
      calls.push(route.request().postDataJSON());
      const artifact=frame("artifact",{id:"passed-source-quiz",language:"igseek_quiz",title:bank.title,content:JSON.stringify(bank)});
      const unrelated=frame("artifact",{id:"must-not-display",language:"html",title:"Unexpected artifact",content:"<b>Unexpected</b>"});
      return route.fulfill({contentType:"text/event-stream",body:(calls.length===1?unrelated+artifact:"")+frame("delta","Fixture source reply")+frame("done",1)});
    }
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on("console",m=>{if(/pdf|worker/i.test(m.text()))console.error(m.text())});
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded",timeout:90000});
  const view=page.locator(".ig-assistant-view");
  const field=view.getByRole("textbox",{name:"Message text",exact:true});
  await field.fill("Create a quiz from attached material");
  await view.getByRole("button",{name:"Attach sources",exact:true}).click();
  const dlg=page.getByRole("dialog",{name:"Attach sources",exact:true});
  const input=dlg.locator("input[type=file]");
  await input.setInputFiles({name:"lecture.pdf",mimeType:"application/pdf",buffer:pdf()});
  await dlg.getByRole("button",{name:"Remove lecture.pdf",exact:true}).waitFor({timeout:8000}).catch(async e=>{throw Error("PDF dialog: "+await dlg.innerText(),{cause:e})});
  await dlg.locator("summary").filter({hasText:"lecture.pdf"}).click();
  assert.match(await dlg.locator("pre").innerText(),/meiosis produces four cells/);
  const png=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");canvas.width=280;canvas.height=120;const g=canvas.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,280,120);g.fillStyle="#111";g.fillText("Study photo",30,60);return canvas.toDataURL("image/png").split(",")[1];
  });
  await input.setInputFiles({name:"page.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});
  await dlg.getByRole("button",{name:"Remove page.png",exact:true}).waitFor();
  await dlg.locator("summary").filter({hasText:"page.png"}).click();
  assert.equal(await dlg.getByRole("img",{name:"page.png"}).isVisible(),true);
  await dlg.getByRole("button",{name:"Back to message",exact:true}).click();
  await field.fill("Explain this photo");assert.ok(await view.getByRole("button",{name:"Send",exact:true}).isDisabled());
  await field.fill("Create a quiz from the photo and lecture");await view.getByRole("button",{name:"Send",exact:true}).click();
  await view.getByText("Fixture source reply",{exact:true}).waitFor();
  await view.locator("[data-learning-quiz]").waitFor();
  assert.equal(await view.getByText("Unexpected artifact",{exact:true}).count(),0);
  assert.match(await view.locator("[data-learning-quiz]").innerText(),/Meiosis review/);
  assert.equal(calls.length,1);
  assert.equal(calls[0].messages.length,1);
  assert.equal(calls[0].assistantSources.length,2);
  assert.match(calls[0].assistantSources[0].text,/meiosis produces four cells/);
  assert.equal(calls[0].assistantSources[1].text,"[IGseek: selected photo source]");
  assert.ok(calls[0].userAttachments[0].dataUrl.startsWith("data:image/jpeg;base64,"));
  assert.equal(calls[0].assistantConversationAction,undefined);
  assert.equal(calls[0].browserThreadId,undefined);
  assert.ok(!(await page.evaluate(()=>Object.values(localStorage).some(v=>typeof v==="string"&&(/meiosis produces four cells|selected photo source|Fixture source reply/).test(v)))));
  await field.fill("Create a calculator for percentages");await view.getByRole("button",{name:"Send",exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll(".ig-assistant-view textarea").length>0);
  await page.waitForTimeout(500);
  assert.equal(calls.length,2);assert.equal(calls[1].assistantConversationAction,undefined);assert.equal(calls[1].assistantSources,undefined);
  assert.equal(calls[1].messages.length,1);assert.equal(calls[1].messages[0].content,"Create a calculator for percentages");
});
