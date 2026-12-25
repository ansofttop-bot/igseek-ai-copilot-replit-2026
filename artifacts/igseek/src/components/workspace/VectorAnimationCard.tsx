import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Download, Layers3 } from "lucide-react";
import { parseVectorAnimation, sampleVectorAttrs, vectorTransform, vectorSvgAttributes, sampleMetric, activeVectorVariant, vectorVisible, type VectorScene, type VectorShape } from "@/lib/vector-animation";
import { saveChatFile, legacyFilename } from "@/lib/save-chat-file";
import { toast } from "sonner";

type Props={title:string;content:string;ru:boolean;startPaused?:boolean};
function VectorElement({shape,progress}:{shape:VectorShape;progress:number}) {
  const values=sampleVectorAttrs(shape,progress);
  const props=vectorSvgAttributes(shape.type,values);
  // Fixed tag branches, fixed attributes, and React-escaped text. No raw HTML.
  switch(shape.type){
    case "rect":return <rect {...props}/>;
    case "circle":return <circle {...props}/>;
    case "ellipse":return <ellipse {...props}/>;
    case "line":return <line {...props}/>;
    case "path":return <path {...props}/>;
    case "polygon":return <polygon {...props}/>;
    case "polyline":return <polyline {...props}/>;
    case "text":return <text {...props} fontFamily="system-ui, sans-serif">{String(values.text??"")}</text>;
  }
}
function VectorPlayer({scene,title,ru,startPaused}:{scene:VectorScene;title:string;ru:boolean;startPaused?:boolean}) {
  const [progress,setProgress]=useState(0);
  const progressRef=useRef(0);
  const [playing,setPlaying]=useState(()=>!startPaused&&typeof window!=="undefined"&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [inView,setInView]=useState(true);
  const [variant,setVariant]=useState("__auto__");
  const [speed,setSpeed]=useState(1);
  const container=useRef<HTMLElement|null>(null);
  const svg=useRef<SVGSVGElement|null>(null);
  const seek=(value:number)=>{progressRef.current=Math.max(0,Math.min(1,value));setProgress(progressRef.current);};
  useEffect(()=>{
    if(typeof IntersectionObserver==="undefined"||!container.current)return;
    const obs=new IntersectionObserver(entries=>setInView(entries.some(e=>e.isIntersecting)),{threshold:0.05});obs.observe(container.current);
    return ()=>obs.disconnect();
  },[]);
  useEffect(()=>{
    if(!playing||!inView)return;
    let raf=0,last=0;
    const tick=(now:number)=>{
      if(!last){last=now;}
      const delta=now-last;
      if(delta>=32){
        last=now;let next=progressRef.current+Math.min(delta,200)*speed/(scene.duration*1000);
        if(next>=1&&!scene.loop){seek(1);setPlaying(false);return;}
        if(next>=1)next%=1;
        seek(next);
      }
      raf=requestAnimationFrame(tick);
    };
    raf=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(raf);
  },[playing,inView,speed,scene.duration,scene.loop]);
  const active=activeVectorVariant(scene,variant,progress);
  const t=scene.timeline;
  const time=t?(t.min+(t.max-t.min)*progress).toFixed(t.decimals??(Number.isInteger(t.min)&&Number.isInteger(t.max)?0:1))+(t.unit?" "+t.unit:""):(progress*scene.duration).toFixed(1)+(ru?" с":" s");
  const reset=()=>{seek(0);setPlaying(false);};
  const save=async(format:"svg"|"json")=>{
    try {
      const body=format==="json"?JSON.stringify(scene,null,2):svg.current?new XMLSerializer().serializeToString(svg.current):"";
      if(!body)throw Error();
      const f=new File([body],legacyFilename(title,format),{type:format==="svg"?"image/svg+xml":"application/json"});
      if(await saveChatFile(f)==="unsupported")toast.error(ru?"Скачивание не поддерживается в этой версии приложения.":"Downloading is not supported in this app version.");
    }catch{toast.error(ru?"Не удалось скачать сцену.":"Could not download the scene.");}
  };
  const buttonClass="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand";
  return (
    <section ref={container} data-testid="vector-animation-card" className="w-full min-w-0 overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 border-b border-border">
        <div className="flex min-w-0 items-center gap-2"><Layers3 size={17} className="shrink-0 text-brand" aria-hidden="true"/><div><h3 className="text-sm font-semibold break-words">{title}</h3><span className="text-[11px] text-muted-foreground">{ru?"Интерактивная векторная анимация":"Interactive vector animation"} · SVG</span></div></div>
        <div className="flex gap-1">
          <button type="button" className={buttonClass} onClick={()=>{if(progress>=1&&!scene.loop)seek(0);setPlaying(v=>!v);}} aria-label={playing?(ru?"Пауза":"Pause"):(ru?"Воспроизвести":"Play")}>{playing?<Pause size={15}/>:<Play size={15}/>}</button>
          <button type="button" className={buttonClass} onClick={reset} aria-label={ru?"Сбросить анимацию":"Reset animation"}><RotateCcw size={15}/></button>
        </div>
      </header>
      <div className="relative w-full overflow-hidden select-none" style={{aspectRatio:scene.width+"/"+scene.height,background:scene.background||"#eef2f7"}}>
        <svg ref={svg} aria-label={title} role="img" xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${scene.width} ${scene.height}`} width="100%" height="100%" style={{display:"block"}}>
          <title>{title}</title><rect x={0} y={0} width={scene.width} height={scene.height} fill={scene.background||"#eef2f7"}/>
          {scene.layers.map((layer,i)=>{
            if(!vectorVisible(layer.variants,active))return null;
            const attrs=sampleVectorAttrs(layer,progress);
            return <g key={i} opacity={typeof attrs.opacity==="number"?attrs.opacity:1} transform={vectorTransform(attrs)}>{layer.shapes.map((shape,j)=>vectorVisible(shape.variants,active)?<VectorElement key={j} shape={shape} progress={progress}/>:null)}</g>;
          })}
        </svg>
        <div className="absolute left-2 top-2 rounded-md bg-black/65 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm tabular-nums">{time}{active?" · "+active:""}</div>
      </div>
      {!!scene.metrics?.length&&<div className="grid gap-1.5 border-t border-border p-3" style={{gridTemplateColumns:"repeat(auto-fit,minmax(82px,1fr))"}}>
        {scene.metrics.map((metric,i)=><div key={i} className="min-w-0 rounded-lg bg-muted/40 p-2 text-center"><div className="text-[11px] text-muted-foreground break-words">{metric.label}</div><div className="mt-1 text-xs font-semibold tabular-nums break-words">{sampleMetric(metric,progress)}</div></div>)}
      </div>}
      <div className="space-y-3 border-t border-border p-3">
        <div>
          <label className="flex items-center justify-between gap-2 text-xs font-medium"><span>{t?.label||(ru?"Время":"Timeline")}</span><span className="text-muted-foreground tabular-nums">{time}</span></label>
          <input type="range" min={0} max={1000} value={Math.round(progress*1000)} onChange={e=>{setPlaying(false);seek(Number(e.target.value)/1000);}}
            aria-label={t?.label||(ru?"Время анимации":"Animation timeline")} aria-valuetext={time} className="mt-2 w-full accent-brand"/>
        </div>
        <div className="flex flex-wrap gap-2">
          {scene.variants&&<label className="min-w-[140px] flex-1 text-xs text-muted-foreground">{scene.variantLabel||(ru?"Вариант":"Variant")}<select value={variant} onChange={e=>setVariant(e.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-xs text-foreground"><option value="__auto__">{ru?"Цикл":"Automatic cycle"}</option>{scene.variants.map(v=><option key={v} value={v}>{v}</option>)}</select></label>}
          <label className="min-w-[90px] text-xs text-muted-foreground">{ru?"Скорость":"Speed"}<select value={speed} onChange={e=>setSpeed(Number(e.target.value))} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-xs text-foreground">{[.5,1,1.5,2].map(n=><option value={n} key={n}>{n}×</option>)}</select></label>
        </div>
        {scene.description&&<p className="text-xs leading-relaxed text-muted-foreground">{scene.description}</p>}
        <div className="flex flex-wrap gap-1.5"><button type="button" onClick={()=>void save("svg")} className={buttonClass}><Download size={14}/>{ru?"SVG-кадр":"SVG frame"}</button><button type="button" onClick={()=>void save("json")} className={buttonClass}><Download size={14}/>{ru?"Сцена JSON":"Scene JSON"}</button></div>
      </div>
    </section>
  );
}

export function VectorAnimationCard({title,content,ru,startPaused}:Props){
  const scene=useMemo(()=>parseVectorAnimation(content),[content]);
  if(!scene)return <div role="alert" className="rounded-xl border border-border bg-surface p-3 text-sm text-muted-foreground">{ru?"Не удалось прочитать векторную сцену. Попросите создать её повторно.":"Could not read the vector scene. Ask to generate it again."}</div>;
  return <VectorPlayer key={content.length+":"+title} scene={scene} title={title} ru={ru} startPaused={startPaused}/>;
}
