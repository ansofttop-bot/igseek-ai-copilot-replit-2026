import { useEffect, useRef } from "react";
import {
  ACESFilmicToneMapping, BufferGeometry, Color, DirectionalLight, Group, HemisphereLight,
  Material, Mesh, OrthographicCamera, PCFShadowMap, Scene, SRGBColorSpace, WebGLRenderer,
  DataTexture, FloatType, EquirectangularReflectionMapping, RGBAFormat, PMREMGenerator,
} from "three";
import { createKitsunBody } from "./body";
import { createKitsunHead } from "./head";
import { createKitsunFace } from "./face";
import { bakeKitsunContact, createKitsunMaterials, updateKitsunMaterials } from "./materials";
import { createKitsunMotion } from "./motion";
import type { KitsunAvatarProps } from "./types";

export type { KitsunAvatarProps } from "./types";
const full = { position: "absolute", inset: 0, width: "100%", height: "100%", display:"block", pointerEvents:"none" } as const;
const frameMs = 1000/30;

// Transparent, self-lit portrait; no canvas background, floor, DOM shadow or backdrop.
// The key is raking and the left edge catches a narrow strip light: even at 72px the
// tucked paws, ear folds, and the ribbon of tail remain separately readable.
// Analytic, low-resolution studio HDR: two broad silk softboxes and an overhead card.
// It is used only for reflections/indirect light, never drawn as a background.
function makeSoftboxes(gl:WebGLRenderer,scene:Scene) {
  const width=128,height=64,data=new Float32Array(width*height*4);
  const patches = [[-.62,.14,.72, 2.6, .31, 1,.92,.82],[.53,.64,.41, 3.6,.57, 1,.88,.79],[-.61,.31,-.64, 3.1,.42, 1,.89,.76]];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const lat=((y+.5)/height-.5)*Math.PI, lon=((x+.5)/width-.5)*Math.PI*2;
    const nx=Math.cos(lat)*Math.cos(lon),ny=Math.sin(lat),nz=Math.cos(lat)*Math.sin(lon);
    let r=.10+ny*.05,g=.09+ny*.05,b=.08+ny*.065;
    for(const [a,c,d,k,rad,rr,gg,bb] of patches) {
      const cos=(nx*a+ny*c+nz*d)/Math.hypot(a,c,d);
      const q = Math.max(0,Math.min(1,(cos-Math.cos(rad*1.25))/(Math.cos(rad*.75)-Math.cos(rad*1.25))));
      const light=q*q*(3-2*q)*k;r+=light*rr;g+=light*gg;b+=light*bb;
    }
    const i=4*(y*width+x);data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=1;
  }
  const texture=new DataTexture(data,width,height,RGBAFormat,FloatType);
  texture.mapping=EquirectangularReflectionMapping;texture.needsUpdate=true;
  const bake = new PMREMGenerator(gl);
  try {
    const atlas=bake.fromEquirectangular(texture);scene.environment=atlas.texture;scene.environmentIntensity=.59;
    return atlas;
  } finally {bake.dispose();texture.dispose();}
}
function makeStudio(scene: Scene) {
  const dome = new HemisphereLight(0xfff1e4, 0x9e785e, .68);
  const key = new DirectionalLight(0xffeddc, 1.75);
  key.position.set(3.5, 3.9, 2.8);
  key.castShadow = true;
  Object.assign(key.shadow.camera, {left:-1.55, right:1.55, top:1.70, bottom:-1.70, near:.15, far:10});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(512,512); key.shadow.normalBias=.006; key.shadow.bias=-.0003; key.shadow.intensity=.35; key.shadow.radius=1.5;
  const fill = new DirectionalLight(0xffe6d3, .39); fill.position.set(-2.2, .95, 4.3);
  const rim = new DirectionalLight(0xffd6a5, 2.1); rim.position.set(-2.5, 1.5, -1.5);
  const silk = new DirectionalLight(0xffeedf, .56); silk.position.set(2.2, 1.2, -2.4);
  scene.add(dome, key, key.target, fill, rim, silk);
  return key;
}

export function KitsunAvatar(props: KitsunAvatarProps) {
  const host = useRef<HTMLSpanElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const poster = useRef<HTMLImageElement>(null);
  const latest = useRef(props), invalidate = useRef<(() => void) | null>(null);
  latest.current = props;

  useEffect(() => {
    const el = host.current, view = canvas.current, img = poster.current;
    if (!el || !view || !img) return;
    let renderer: WebGLRenderer | undefined, frame = 0, aborted = false, lost = false, inView = true;
    let last = 0, w = 0, h = 0, pixelRatio = 0, colorKey = "", first = true, measure = true;
    const show = (ready:boolean) => {
      el.dataset.kitsunRenderer = ready ? "webgl" : "poster";
      view.style.visibility = ready ? "visible" : "hidden"; img.style.visibility = ready ? "hidden" : "visible";
    };
    show(false);
    try {
      renderer = new WebGLRenderer({canvas:view, alpha:true, antialias:true, premultipliedAlpha:true, powerPreference:"low-power", stencil:false});
    } catch { return; }
    const gl = renderer;
    const scene = new Scene(), root = new Group();
    const params = latest.current;
    const materials = createKitsunMaterials(params.theme,params.color);
    const geometries = new Set<BufferGeometry>(), surfaces = new Set<Material>(Object.values(materials));
    const key = makeStudio(scene);
    let environment: ReturnType<typeof makeSoftboxes> | undefined;
    const camera = new OrthographicCamera(-1.40, 1.40, 1.40, -1.40, .1, 25);
    camera.position.set(.60,.71,6.6); camera.lookAt(.053,.277,.04); camera.updateMatrixWorld();
    const collect = (o: unknown) => {
      if (!(o instanceof Mesh)) return;
      geometries.add(o.geometry);
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) surfaces.add(mat);
    };
    const cleanupGpu = () => {
      scene.traverse(collect); geometries.forEach(g=>g.dispose()); surfaces.forEach(m=>m.dispose());
      environment?.dispose();key.shadow.dispose(); gl.dispose();
    };
    let animate: ReturnType<typeof createKitsunMotion>;
    try {
      const body = createKitsunBody(materials); root.add(body.body);
      const head = createKitsunHead(materials); head.head.rotation.set(-.025,.39,.235,"ZXY"); root.add(head.head);
      const face = createKitsunFace(materials); head.head.add(face.face);
      scene.add(root); bakeKitsunContact(root,materials);
      root.traverse(o => {
        if (o instanceof Mesh) {
          collect(o); o.castShadow=true; o.receiveShadow=true;
        }
      });
      animate = createKitsunMotion({...body,...head,...face,root});
      gl.setClearColor(new Color(0x000000),0); gl.outputColorSpace=SRGBColorSpace;
      gl.toneMapping=ACESFilmicToneMapping; gl.toneMappingExposure=1.005;
      try {environment=makeSoftboxes(gl,scene);} catch { /* Direct studio still works without float targets. */ }
      gl.shadowMap.enabled=false; gl.shadowMap.type=PCFShadowMap;
    } catch { cleanupGpu(); return; }
    const mq=window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const moving = () => latest.current.motion && !mq?.matches;
    const stop = () => { if(frame) cancelAnimationFrame(frame); frame=0; last=0; };
    const draw = (time:number) => {
      frame=0; if (aborted || lost || !inView || document.hidden) { last=0; return; }
      let nw=w, nh=h;
      if(measure){const rect=el.getBoundingClientRect();nw=Math.round(rect.width);nh=Math.round(rect.height);measure=false;}
      if(!nw||!nh) {last=0;return;}
      if(last && moving() && time-last < frameMs-1){frame=requestAnimationFrame(draw);return;}
      try {
        const dpr=Math.min(2,window.devicePixelRatio || 1, 640 / Math.max(nw,nh));
        if(nw!==w || nh!==h || dpr!==pixelRatio) {
          w=nw; h=nh; pixelRatio=dpr; gl.setPixelRatio(dpr); gl.setSize(w,h,false);
          const aspect=w/h, half=1.30;
          camera.left=-half*Math.max(1,aspect);camera.right=-camera.left;
          camera.top=half*Math.max(1,1/aspect);camera.bottom=-camera.top;camera.updateProjectionMatrix();
        }
        const p=latest.current, k=p.theme+p.color;
        if(colorKey!==k){updateKitsunMaterials(materials,p.theme,p.color);colorKey=k;}
        animate.update(last ? Math.min(.1,(time-last)/1000) : 0, p.state, moving(), p.gesture);
        gl.render(scene,camera); last=time;
        if(first) {
          show(true); first=false;
          el.dataset.kitsunTriangles=String(gl.info.render.triangles);
          el.dataset.kitsunDraws=String(gl.info.render.calls);
        }
        if(moving()) frame=requestAnimationFrame(draw);
      } catch { lost=true; stop(); show(false); }
    };
    const refresh=() => { measure=true;stop(); if(!aborted&&!lost&&inView&&!document.hidden) frame=requestAnimationFrame(draw); };
    invalidate.current=refresh;
    const loss=(e:Event)=>{e.preventDefault();lost=true;stop();show(false);};
    const restore=()=>{
      // PMREM stores irradiance in a GPU render target; its contents, unlike the
      // sculpt geometry, cannot be reuploaded automatically after context loss.
      try {environment?.dispose();scene.environment=null;environment=makeSoftboxes(gl,scene);} catch { /* Direct lights remain. */ }
      lost=false;first=true;w=h=0;refresh();
    };
    view.addEventListener("webglcontextlost",loss); view.addEventListener("webglcontextrestored",restore);
    document.addEventListener("visibilitychange",refresh); mq?.addEventListener?.("change",refresh);
    const resize=typeof ResizeObserver==="function" ? new ResizeObserver(refresh) : null; resize?.observe(el);
    const io=typeof IntersectionObserver==="function" ? new IntersectionObserver(entries=>{
      const visible=entries.some(e=>e.isIntersecting); if(visible!==inView){inView=visible;refresh();}
    }) : null; io?.observe(el);
    refresh();
    return () => {
      aborted=true;invalidate.current=null;stop();io?.disconnect();resize?.disconnect();
      view.removeEventListener("webglcontextlost",loss);view.removeEventListener("webglcontextrestored",restore);
      document.removeEventListener("visibilitychange",refresh);mq?.removeEventListener?.("change",refresh);
      animate.reset();cleanupGpu();
      // React's development strict-mode reuses this very same canvas on its
      // synthetic unmount, so only relinquish a genuinely detached context.
      queueMicrotask(()=>{if(!view.isConnected)gl.forceContextLoss();});
    };
  },[]);
  useEffect(()=>{invalidate.current?.();},[props.state,props.motion,props.color,props.theme,props.gesture]);

  return <span aria-hidden="true" data-kitsun-avatar="" data-kitsun-renderer="poster" ref={host}
    style={{position:"relative",display:"block",width:"100%",height:"100%",isolation:"isolate",pointerEvents:"none"}}>
    <img ref={poster} data-kitsun-poster="" alt="" draggable={false} src={props.theme==="light"?"/kitsun/kitsun-sand.png":"/kitsun/kitsun-pearl.png"} style={{...full,objectFit:"contain"}} />
    <canvas ref={canvas} data-kitsun-canvas="" aria-hidden="true" style={{...full,visibility:"hidden"}}/>
  </span>;
}
export default KitsunAvatar;
