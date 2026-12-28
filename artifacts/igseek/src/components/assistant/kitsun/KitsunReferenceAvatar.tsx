import { useEffect, useRef } from "react";
import { createReferenceEvents } from "./reference-events";
import { createReferenceMotion, type ReferencePose } from "./reference-motion";
import type { KitsunAvatarProps } from "./types";

/** The original, user-approved portrait is a color texture, not re-lit geometry.
 * A tessellated mesh animates the character's features in place, maintaining its
 * fur, silhouette, highlights and expression without switching to generated art.
 */
export const KITSUN_REFERENCE_PORTRAIT = "/kitsun/reference-portrait.webp";
const full = { position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", pointerEvents: "none" } as const;
const STEP = 1000 / 30;
const GRID = 104;

type GL = WebGLRenderingContext | WebGL2RenderingContext;

function tessellation() {
  const vertices = new Float32Array((GRID + 1) * (GRID + 1) * 2);
  const indices = new Uint16Array(GRID * GRID * 6);
  let pi = 0, ii = 0;
  for (let y = 0; y <= GRID; y++) for (let x = 0; x <= GRID; x++) {
    vertices[pi++] = x / GRID; vertices[pi++] = y / GRID;
    if (x === GRID || y === GRID) continue;
    const a = y * (GRID + 1) + x, b = a + 1, c = a + GRID + 1, d = c + 1;
    indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
    indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
  }
  return { vertices, indices };
}

// UVs are the original portrait's square coordinates, top-left origin. Every
// field has an identity rest transform; the camera has no effect on the pixels
// unless there is actual motion. Each local deformation fades into its neighbors.
const deformation = `
vec2 rot(vec2 v, float a) { float c=cos(a), s=sin(a); return vec2(c*v.x-s*v.y,s*v.x+c*v.y); }
float ellipse(vec2 q, vec2 r) { return length(q/r); }
vec2 ear(vec2 p, vec2 root, vec2 tip, float curl, float direction) {
  vec2 axis=tip-root;
  float t=dot(p-root,axis)/dot(axis,axis);
  float side=abs(dot(p-root,normalize(vec2(-axis.y,axis.x))));
  float weight=smoothstep(.02,.84,t)*(1.0-smoothstep(.085,.156,side))*(1.0-smoothstep(.26,.39,p.y));
  vec2 local=p-root;
  vec2 altered=rot(local,.19*curl*direction);
  altered+=axis*(-.025*abs(curl));
  return (altered-local)*weight;
}
vec2 eye(vec2 p, vec2 center, vec2 radius, float angle, float blink, vec2 look) {
  vec2 s=rot(p-center,-angle);
  // The dark eye and its crease compress vertically towards the lid line;
  // adjacent fur stretches in a smooth monotonic falloff, with no cut-out seam.
  float width=1.0-smoothstep(radius.x*.90,radius.x*1.48,abs(s.x));
  float height=1.0-smoothstep(radius.y*.88,radius.y*2.35,abs(s.y));
  float b=clamp(blink,0.0,1.0);
  float irisWeight=1.0-smoothstep(.38,1.10,ellipse(s,radius));
  vec2 q=s+rot(look,-angle)*irisWeight*(1.0-b);
  q.y-=s.y*.935*b*width*height;
  return rot(q-s,angle);
}
vec2 deform(vec2 p, out float z) {
  vec2 d=vec2(0.0);
  // Body lift/stretch acts around the seated paws, not a floating whole image.
  float bodyMask=1.0-smoothstep(.90,1.0,p.y);
  d.y-=(.014*uBody.x+.020*uBody.y*(.95-p.y))*bodyMask;
  float chestWeight=smoothstep(.53,.69,p.y)*(1.0-smoothstep(.84,.95,p.y))*(1.0-smoothstep(.62,.77,p.x));
  d.x+=(p.x-.475)*.095*uBody.w*chestWeight;
  d.y-=.006*uBody.w*chestWeight;

  // Tail is a continuous local brush warp, anchored at its overlap with torso.
  float edgeX=mix(.653,.55,smoothstep(.60,.78,p.y));
  edgeX=mix(edgeX,.305,smoothstep(.785,.962,p.y));
  float tailWeight=smoothstep(.545,.65,p.y)*smoothstep(edgeX-.032,edgeX+.09,p.x);
  float tailTip=1.0-smoothstep(.923,.985,p.y);
  vec2 tailLocal=p-vec2(.594,.742);
  vec2 tailDelta=rot(tailLocal,-.105*uTail.x)-tailLocal;
  tailDelta+=vec2(.021*uTail.x,-.031*uTail.y)*tailTip;
  d+=tailWeight*tailDelta;

  // Eye/ear/muzzle deformation is done before the head's shallow 3D turn.
  vec2 f=p+ear(p,vec2(.374,.263),vec2(.192,.116),uEar.x,-1.0)
          +ear(p,vec2(.584,.267),vec2(.560,.031),uEar.y,1.0);
  vec2 look=vec2(uFace.x*.008,-uFace.y*.005);
  f+=eye(p,vec2(.437,.416),vec2(.068,.040),.045,uEar.z,look);
  f+=eye(p,vec2(.611,.381),vec2(.044,.045),-.47,uEar.w,look);
  vec2 m=p-vec2(.550,.479);
  float mouthZone=1.0-smoothstep(.48,1.25,ellipse(m,vec2(.065,.046)));
  float corners=smoothstep(.004,.04,abs(m.x))*(1.0-smoothstep(.044,.069,abs(m.x)));
  f.y+=mouthZone*(.009*max(uFace.z,0.0)+m.y*.28*uFace.z-.008*uFace.w*corners);

  float headMask=1.0-smoothstep(.546,.702,p.y);
  vec2 center=vec2(.487,.409), neck=vec2(.457,.584);
  vec2 q=f-center;
  float depth=.098*sqrt(max(0.0,1.0-dot(q/vec2(.37,.26),q/vec2(.37,.26))));
  float yaw=.18*uHead.x;
  f.x=center.x+q.x*cos(yaw)+depth*sin(yaw);
  // A shallow, perspective-like front/back turn of the textured mesh: the
  // actual authored surface moves in z while preserving the original neutral view.
  z=headMask*(-q.x*sin(yaw)+depth*(cos(yaw)-1.0));
  f.y=center.y+q.y*(1.0+.026*uHead.w)+.017*uHead.x*q.x;
  f=neck+rot(f-neck,.105*uHead.y);
  f.y-=.021*uHead.z;
  d+=headMask*(f-p);

  vec2 shifted=p+d;
  vec2 base=vec2(.515,.946);
  shifted=base+rot(shifted-base,.068*uBody.z);
  // Keep the entire fur edge in the supplied crop even when the ears move.
  float safe=smoothstep(0.0,.030,p.y)*(1.0-smoothstep(.978,1.0,p.y));
  return p+(shifted-p)*safe;
}`;

function shaderSources(modern: boolean) {
  const vs = `${modern ? "#version 300 es\n" : ""}precision highp float;
${modern ? "in" : "attribute"} vec2 aUv;
${modern ? "out" : "varying"} vec2 vUv;
uniform vec2 uFit;
uniform vec4 uHead,uEar,uFace,uBody,uTail;
${deformation}
void main() {
  vUv=aUv;
  float depth;
  vec2 p=deform(aUv,depth);
  // Orthographic portrait fit exactly matches object-fit:contain; a neutral
  // rig contains the same UV/pixel correspondence as the PNG/WebP fallback.
  vec2 xy=(p*2.0-1.0)*vec2(1.0,-1.0)*uFit;
  gl_Position=vec4(xy,depth,1.0);
}`;
  const fs = `${modern ? "#version 300 es\n" : ""}precision mediump float;
${modern ? "in" : "varying"} vec2 vUv;
uniform sampler2D uPortrait;
${modern ? "out vec4 outColor;" : ""}
void main() {
  ${modern ? "outColor=texture(uPortrait,vUv);" : "gl_FragColor=texture2D(uPortrait,vUv);"}
}`;
  return { vs, fs };
}

interface Surface {
  render: (pose: ReferencePose, width: number, height: number) => void;
  dispose: () => void;
  triangles: number;
}

function buildSurface(gl: GL, image: HTMLImageElement): Surface {
  const modern = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
  const { vs, fs } = shaderSources(modern);
  const shaders: WebGLShader[] = [], buffers: WebGLBuffer[] = [];
  let program: WebGLProgram | null = null, texture: WebGLTexture | null = null;
  const dispose = () => {
    if (texture) gl.deleteTexture(texture);
    buffers.forEach(b => gl.deleteBuffer(b));
    shaders.forEach(s => gl.deleteShader(s));
    if (program) gl.deleteProgram(program);
  };
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Portrait shader unavailable");
    shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error("Portrait shader failed");
    return shader;
  };
  try {
    program = gl.createProgram();
    if (!program) throw new Error("Portrait program unavailable");
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Portrait link failed");
    gl.useProgram(program);
    const { vertices, indices } = tessellation();
    const points = gl.createBuffer(), triangles = gl.createBuffer();
    if (points) buffers.push(points); if (triangles) buffers.push(triangles);
    if (!points || !triangles) throw new Error("Portrait mesh unavailable");
    gl.bindBuffer(gl.ARRAY_BUFFER, points); gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, "aUv");
    if (location < 0) throw new Error("Portrait mesh attribute unavailable");
    gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    texture = gl.createTexture();
    if (!texture) throw new Error("Portrait texture unavailable");
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (modern) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const fit = gl.getUniformLocation(program, "uFit"), head = gl.getUniformLocation(program,"uHead");
    const ear = gl.getUniformLocation(program,"uEar"), face = gl.getUniformLocation(program,"uFace");
    const body = gl.getUniformLocation(program,"uBody"), tail = gl.getUniformLocation(program,"uTail");
    gl.uniform1i(gl.getUniformLocation(program,"uPortrait"), 0);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.clearColor(0,0,0,0);
    if (gl.getError() !== gl.NO_ERROR) throw new Error("Portrait texture setup failed");
    return {
      triangles: indices.length / 3,
      render(p, width, height) {
        gl.viewport(0,0,width,height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(fit, Math.min(1,height/width), Math.min(1,width/height));
        gl.uniform4f(head,p.headYaw,p.headTilt,p.headLift,p.headStretch);
        gl.uniform4f(ear,p.leftEarCurl,p.rightEarCurl,p.leftBlink,p.rightBlink);
        gl.uniform4f(face,p.eyeLookX,p.eyeLookY,p.mouth,p.smile);
        gl.uniform4f(body,p.bodyLift,p.bodyStretch,p.bodyTilt,p.breath);
        gl.uniform4f(tail,p.tailWag,p.tailLift,0,0);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      },
      dispose,
    };
  } catch (error) { dispose(); throw error; }
}

export function KitsunReferenceAvatar(props: KitsunAvatarProps) {
  const host=useRef<HTMLSpanElement>(null), canvas=useRef<HTMLCanvasElement>(null), poster=useRef<HTMLImageElement>(null);
  const latest=useRef(props), invalidate=useRef<(() => void) | null>(null);
  latest.current=props;
  useEffect(() => {
    const hostNode=host.current, canvasNode=canvas.current, posterNode=poster.current;
    if (!hostNode || !canvasNode || !posterNode) return;
    const el: HTMLSpanElement=hostNode, view: HTMLCanvasElement=canvasNode, img: HTMLImageElement=posterNode;
    // Sample randomness once per appearance, never in the render loop.
    const motion=createReferenceMotion(Math.floor(Math.random() * 0x100000000));
    const events=createReferenceEvents();
    let gl: GL | null=null, surface: Surface | null=null, request=0, last=0;
    let stopped=false, lost=false, visible=true, measured=false, readWidth=0, readHeight=0, painted=false;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const moving=()=>latest.current.motion&&!reduced.matches;
    const show=(ready: boolean)=>{
      el.dataset.kitsunRenderer=ready?"webgl":"poster";
      view.style.visibility=ready?"visible":"hidden";
      img.style.visibility=ready?"hidden":"visible";
    };
    const stop=()=>{if(request)cancelAnimationFrame(request);request=0;last=0;};
    const eligible=()=>!stopped&&!lost&&visible&&!document.hidden;
    function draw(now: number) {
      request=0;
      if(!surface||!eligible()) {last=0;return;}
      if (last && moving() && now-last < STEP-1) { request=requestAnimationFrame(draw);return; }
      if(!measured){const rect=el.getBoundingClientRect();readWidth=rect.width;readHeight=rect.height;measured=true;}
      if(!readWidth||!readHeight){last=0;return;}
      const dpr=Math.min(window.devicePixelRatio || 1, 3, 640/Math.max(readWidth,readHeight));
      const width=Math.max(1,Math.round(readWidth*dpr)), height=Math.max(1,Math.round(readHeight*dpr));
      if(view.width!==width)view.width=width;
      if(view.height!==height)view.height=height;
      const p=latest.current;
      try {
        const dt=last?Math.min(.1,(now-last)/1000):0, enabled=moving();
        const pose=motion.update(dt,p.state,enabled,p.gesture);
        surface.render(events.apply(pose,p.cue,dt,enabled),width,height);
        last=now;
        if(!painted) { painted=true;show(true); }
        if(moving())request=requestAnimationFrame(draw);
      } catch {stop();show(false);surface.dispose();surface=null;}
    }
    function refresh() {
      measured=false;
      if(!eligible()||!surface){stop();return;}
      // A prop update or resize should not reset the animator's elapsed time.
      if(!request)request=requestAnimationFrame(draw);
    }
    function prepare() {
      if(!eligible()||surface||!img.complete||!img.naturalWidth)return;
      try {
        const attrs: WebGLContextAttributes={alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:"low-power",depth:false,stencil:false};
        gl=gl??view.getContext("webgl2",attrs)??view.getContext("webgl",attrs);
        if(!gl)return;
        surface=buildSurface(gl,img);
        el.dataset.kitsunTriangles=String(surface.triangles);
        el.dataset.kitsunDraws="1";
        painted=false; refresh();
      } catch { surface?.dispose();surface=null;show(false); }
    }
    const wake=()=>{
      if(eligible()){prepare();refresh();}
      else {stop();motion.reset();events.suspend();}
    };
    const changeMotion=()=>{stop(); if(!moving())motion.reset();wake();};
    const lose=(event: Event)=>{event.preventDefault();lost=true;stop();show(false);surface?.dispose();surface=null;painted=false;};
    const restore=()=>{lost=false;motion.reset();events.suspend();prepare();refresh();};
    show(false);invalidate.current=wake;
    img.addEventListener("load",prepare);
    view.addEventListener("webglcontextlost",lose);view.addEventListener("webglcontextrestored",restore);
    document.addEventListener("visibilitychange",wake);reduced.addEventListener?.("change",changeMotion);
    const resize=typeof ResizeObserver==="function"?new ResizeObserver(wake):null;resize?.observe(el);
    const intersection=typeof IntersectionObserver==="function"?new IntersectionObserver(entries=>{
      visible=entries.some(e=>e.isIntersecting);wake();
    }):null;intersection?.observe(el);
    wake();
    return ()=>{
      stopped=true;invalidate.current=null;stop();resize?.disconnect();intersection?.disconnect();
      img.removeEventListener("load",prepare);
      view.removeEventListener("webglcontextlost",lose);view.removeEventListener("webglcontextrestored",restore);
      document.removeEventListener("visibilitychange",wake);reduced.removeEventListener?.("change",changeMotion);
      surface?.dispose();surface=null;motion.reset();
      // Do not lose a live canvas on React StrictMode's synthetic unmount.
      queueMicrotask(()=>{if(!view.isConnected)gl?.getExtension("WEBGL_lose_context")?.loseContext();});
    };
  },[]);
  useEffect(()=>{invalidate.current?.();},[props.state,props.cue,props.motion,props.gesture]);
  return <span aria-hidden="true" ref={host} data-kitsun-avatar="" data-kitsun-renderer="poster" data-kitsun-style="reference-mesh"
    style={{position:"relative",display:"block",width:"100%",height:"100%",isolation:"isolate",pointerEvents:"none"}}>
    <img ref={poster} data-kitsun-poster="" alt="" draggable={false} src={KITSUN_REFERENCE_PORTRAIT} style={{...full,objectFit:"contain"}}/>
    <canvas ref={canvas} data-kitsun-canvas="" aria-hidden="true" style={{...full,visibility:"hidden"}}/>
  </span>;
}
export default KitsunReferenceAvatar;
