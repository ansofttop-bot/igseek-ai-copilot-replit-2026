// Isolated real Chromium regression test for the Assistant's decorative roll.
// Uses only local CSS and the shipped original portraits, no account/provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(process.env.IGSEEK_APP_ROOT || path.join(here, "../.."));
const { chromium } = createRequire(path.join(app, "package.json"))("playwright-core");
const cssPaths = [
  path.join(app, "src/styles/activity.css"),
  path.join(app, "src/components/assistant/assistant-avatar-motion.css"),
  process.env.IGSEEK_ROLL_CSS || path.join(app, "src/styles/assistant-fox-roll.css"),
];
const css = (await Promise.all(cssPaths.map(file => readFile(file, "utf8")))).join("\n");
const browser = await chromium.launch({
  ...(process.env.IGSEEK_TEST_CHROMIUM ? {executablePath: process.env.IGSEEK_TEST_CHROMIUM} : {}),
  headless: true, args: ["--no-sandbox","--disable-dev-shm-usage"],
});

try {
  for (const [width, height, portraitSize] of [[360,800,56],[1440,900,64]]) {
    for (const [theme, file] of [["dark","fox-ear-blink-still.png"],["light","fox-light-ear-blink-still.png"]]) {
      const png = await readFile(path.join(app,"public/fox",file));
      const page = await browser.newPage({viewport:{width,height},reducedMotion:"no-preference"});
      await page.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1">
        <main class="seek-shell"><header class="ig-assistant-header-identity" style="--fox-size:${portraitSize}px">
          <div class="ig-fox-stage" data-ig-fox-surface data-motion="on" data-fox-state="success" data-fox-theme="${theme}">
            <button type="button" class="ig-fox-trigger" aria-label="Open assistant menu">
              <span class="ig-fox-orb-wrap ig-fox-video-orb">
                <span class="ig-fox-motion" data-ig-avatar data-ig-avatar-pose="idle" data-fox-gesture="roll" aria-hidden="true">
                  <img class="ig-fox-video" alt="" src="data:image/png;base64,${png.toString("base64")}">
                </span>
              </span>
            </button>
            <div class="ig-fox-caption" role="status">Reply ready</div>
          </div></header>
          <div id="chat"><span data-ig-avatar data-fox-gesture="roll"></span></div>
        </main>`);
      await page.addStyleTag({content:css});
      await page.locator("img").evaluate(img=>img.decode());
      const metrics = await page.evaluate(async () => {
        const scope=document.querySelector('[data-ig-fox-surface]');
        const el=scope.querySelector('[data-ig-avatar]');
        const btn=scope.querySelector('button');
        const status=scope.querySelector('[role=status]');
        const measure=n=>JSON.stringify(n.getBoundingClientRect().toJSON());
        const startBtn=measure(btn), startStatus=measure(status);
        const effects=el.getAnimations();
        const roll=effects.find(a=>a.animationName==="ig-assistant-fox-roll");
        if (!roll) throw Error("Roll did not supersede the legacy success nod");
        roll.pause(); await roll.ready;
        const samples=[];
        // Track the signed angular path, center excursion, painted bounds and
        // controls while the real compositor is held at deterministic moments.
        const img=el.querySelector('img'), dim=img.naturalWidth;
        const cnv=document.createElement('canvas');cnv.width=cnv.height=dim;
        const ctx=cnv.getContext('2d');ctx.drawImage(img,0,0);
        const {data}=ctx.getImageData(0,0,dim,dim);
        const points=[]; const bg=data[0], radius=(dim-1)/2;
        for(let i=0;i<dim*dim;i++) if(Math.max(...[0,1,2].map(c=>Math.abs(data[i*4+c]-bg)))>36)
          points.push([(i%dim-radius)/dim,(Math.floor(i/dim)-radius)/dim]);
        let clipped=0, previous=null, travel=0, lo=0, hi=0;
        for(let i=0;i<=40;i++) {
          roll.currentTime=1080*i/40;
          const m=new DOMMatrix(getComputedStyle(el).transform);
          const angle=Math.atan2(m.b,m.a)*180/Math.PI;
          if(previous!==null){let delta=(angle-previous+540)%360-180;travel+=delta;}
          previous=angle;lo=Math.min(lo,travel);hi=Math.max(hi,travel);
          const x0=el.offsetWidth/2, y0=el.offsetHeight/2;
          for(const [x,y] of points){
            const px=x0+m.a*x*el.offsetWidth+m.c*y*el.offsetHeight+m.e;
            const py=y0+m.b*x*el.offsetWidth+m.d*y*el.offsetHeight+m.f;
            if(px<0||py<0||px>el.offsetWidth||py>el.offsetHeight){clipped++;break;}
          }
          if(measure(btn)!==startBtn || measure(status)!==startStatus)throw Error('Outer geometry moved');
          samples.push({center:m.f,angle:travel});
        }
        let activations=0;btn.addEventListener('click',()=>activations++);
        btn.focus();btn.click();
        if(document.activeElement!==btn || activations!==1)throw Error('Menu control lost focus or action');
        const style=getComputedStyle(el);
        const chatEffects=document.querySelector('#chat [data-ig-avatar]').getAnimations().length;
        scope.dataset.motion="off";
        return {duration:roll.effect.getTiming().duration,iterations:roll.effect.getTiming().iterations,
          travel,lo,hi,arc:Math.min(...samples.map(s=>s.center)),clipped,points:points.length,
          chatEffects,effects:effects.map(a=>a.animationName),afterOff:el.getAnimations().length,
          finalPose:style.transform};
      });
      assert.deepEqual(metrics.effects,["ig-assistant-fox-roll"]);
      assert.equal(metrics.duration,1080);assert.equal(metrics.iterations,1);
      assert(Math.abs(metrics.travel-360)<.1);assert(metrics.lo<-.5 && metrics.hi<366);
      assert(metrics.arc<-.6 && metrics.arc>-4);assert(metrics.points>1000);
      assert.equal(metrics.clipped,0);assert.equal(metrics.chatEffects,0);assert.equal(metrics.afterOff,0);
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.deepEqual(await page.evaluate(()=>{
        const s=document.querySelector('[data-ig-fox-surface]');s.dataset.motion="on";
        const el=s.querySelector('[data-ig-avatar]');return [getComputedStyle(el).transform,el.getAnimations().length];
      }),["none",0]);
      console.log(`PASS ${width}px ${theme} · ${metrics.duration}ms · ${metrics.travel.toFixed(2)}° · ${metrics.arc.toFixed(2)}px lift · 0 clipped frames · stationary controls · no out-of-scope/reduced playback`);
      await page.close();
    }
  }
} finally { await browser.close(); }
