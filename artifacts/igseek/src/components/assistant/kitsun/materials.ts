import { Color, MeshPhysicalMaterial, MeshStandardMaterial, Group, Mesh, Float32BufferAttribute, Vector3, Matrix3, DataTexture, RGBAFormat, UnsignedByteType, RepeatWrapping, LinearFilter, LinearMipmapLinearFilter, type Material } from "three";
import type { KitsunAvatarProps, KitsunMaterials } from "./types";

// Build a seamless low-cost height/colour/roughness swatch. Randomness is
// deterministic, periodic and anti-aliased by ordinary texture mipmaps; grain
// therefore looks quiet at icon size and resolves into short soft fibres close up.
function makeNapTexture() {
  const size=256;
  const seed=(x:number,y:number,n:number)=>{
    let v=(x+71)*374761393+(y+103)*668265263+n*19491001;
    v=Math.imul(v^(v>>>13),1274126177); return ((v^(v>>>16))>>>0)/4294967295;
  };
  const layer=(u:number,v:number,nx:number,ny:number,s:number)=>{
    const x=u*nx,y=v*ny,i=Math.floor(x),j=Math.floor(y);
    let a=x-i,b=y-j; a=a*a*(3-2*a);b=b*b*(3-2*b);
    const wrap=(v:number,n:number)=>((v%n)+n)%n;
    const i0=wrap(i,nx),i1=wrap(i+1,nx),j0=wrap(j,ny),j1=wrap(j+1,ny);
    return (seed(i0,j0,s)*(1-a)+seed(i1,j0,s)*a)*(1-b)+(seed(i0,j1,s)*(1-a)+seed(i1,j1,s)*a)*b;
  };
  const bytes=new Uint8Array(size*size*4);
  const height=new Float32Array(size*size);
  const toByte=(n:number)=>Math.max(0,Math.min(255,Math.round(n*255)));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size,v=(y+.5)/size;
    const wave=layer(u,v,6,6,1)-.5;
    const shifted=u+.022*wave;
    const grain=layer(u,v,61,65,57)-.5;
    const strands=layer(shifted,v,76,27,17)-.5;
    const mid=layer(u,v,26,19,29)-.5;
    const fine=layer(u,v,101,107,93)-.5;
    const i=(x+size*y)*4;
    height[x+size*y]=.34*strands+.48*grain+.23*fine+.12*mid;
    bytes[i+2]=toByte(.5+.16*wave+.46*strands+.44*grain+.22*fine);
    bytes[i+3]=toByte(.5+.22*grain+.35*mid);
  }
  // Store texture-space slopes instead of differentiating noise on the raster.
  // Hardware bilinear/mip filtering smooths these at any DPI without 2×2 pixel
  // derivative blocks and without repeating the texture fetches.
  const at=(x:number,y:number)=>height[((x+size)%size)+size*((y+size)%size)];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(x+size*y);
    bytes[i]=toByte(.5+.74*(at(x+1,y)-at(x-1,y)));
    bytes[i+1]=toByte(.5+.74*(at(x,y+1)-at(x,y-1)));
  }
  const tile=new DataTexture(bytes,size,size,RGBAFormat,UnsignedByteType);
  tile.name="Kitsun deterministic microfiber swatch"; tile.wrapS=tile.wrapT=RepeatWrapping;
  tile.magFilter=LinearFilter; tile.minFilter=LinearMipmapLinearFilter; tile.generateMipmaps=true;
  tile.needsUpdate=true;
  return tile;
}

/** Preserve the local sculpt's contact shade and material palette, but add an actual
 * tri-planar nap texture. UV-free (our hand-sculpted surfaces have no UV seams) and
 * attached to each moving piece, not the viewport. The tiny relief perturbs light-
 * catching normals as well as colour; no image overlay or new render pass. */
function attachMatteNap(m: MeshPhysicalMaterial,tile:DataTexture,strength:number) {
  m.customProgramCacheKey=()=>"kitsun-velvet-v3";
  m.onBeforeCompile=(shader)=>{
    shader.uniforms.kitsunNap={value:tile}; shader.uniforms.kitsunNapStrength={value:strength};
    shader.vertexShader=shader.vertexShader
      .replace("#include <common>",`#include <common>
varying vec3 vKitsunLocal;
varying vec3 vKitsunNormal;`)
      .replace("#include <begin_vertex>",`#include <begin_vertex>
vKitsunLocal=position; vKitsunNormal=normal;`);
    shader.fragmentShader=shader.fragmentShader
      .replace("#include <common>",`#include <common>
varying vec3 vKitsunLocal;
varying vec3 vKitsunNormal;
uniform sampler2D kitsunNap;
uniform float kitsunNapStrength;
uniform mat3 normalMatrix;
struct NapSample { vec3 slope; float tint; float rough; };
NapSample kitsunNapSample(){
  vec3 p=vKitsunLocal*4.3;
  vec3 w=pow(abs(normalize(vKitsunNormal)),vec3(3.0));
  w/=max(dot(w,vec3(1.0)),0.001);
  // All sides respect the gentle flow along vertical locks.
  vec4 a=texture2D(kitsunNap,p.zy+vec2(.34,.79))-.5;
  vec4 b=texture2D(kitsunNap,p.xz+vec2(.76,.19))-.5;
  vec4 c=texture2D(kitsunNap,p.xy)-.5;
  NapSample result;
  result.slope=w.x*vec3(0.,a.g,a.r)+w.y*vec3(b.r,0.,b.g)+w.z*vec3(c.r,c.g,0.);
  result.tint=dot(w,vec3(a.b,b.b,c.b)); result.rough=dot(w,vec3(a.a,b.a,c.a));
  return result;
}`)
      .replace("#include <color_fragment>",`#include <color_fragment>
NapSample ktVelvet=kitsunNapSample();
// Barely perceptible colour differences are warmer in shallow valleys.
float ktTint=ktVelvet.tint*kitsunNapStrength;
diffuseColor.rgb*=vec3(1.0+ktTint*.20,1.0+ktTint*.25,1.0+ktTint*.29);`)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
roughnessFactor=clamp(roughnessFactor+ktVelvet.rough*.065,.75,1.0);`)
      .replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
vec3 ktN=normalize(vKitsunNormal);
vec3 ktSlope=ktVelvet.slope-ktN*dot(ktN,ktVelvet.slope);
normal=normalize(normal-normalMatrix*ktSlope*(1.00*kitsunNapStrength));`);
  };
}

type Glaze = "fur" | "cheek" | "muzzle" | "chest" | "tailTip" | "earInner";
const glazes: Glaze[] = ["fur", "cheek", "muzzle", "chest", "tailTip", "earInner"];
// Natural ivory, creamy chest and softly coloured inner ears sit above neutral peach shadows.
// The matte fleece holds its tint independently of the surrounding work space.
const porcelain = {
  dark:  ["#ebd9c8", "#f0e2d4", "#f4e6d9", "#f4e6d4", "#f0dfc9", "#c78f6a"],
  light: ["#b79b87", "#d0b8a2", "#e5d4c2", "#dfc7ae", "#e6d0b4", "#a57a61"],
};
const tintStrength = [.51, .33, .18, .24, .33, .42];
export function updateKitsunMaterials(materials: KitsunMaterials, theme: KitsunAvatarProps["theme"], accent: string) {
  const valid = /^#[\da-f]{6}$/i.test(accent);
  const a = new Color(valid ? accent : 0xffffff);
  const hsl = {h:0,s:0,l:0}; a.getHSL(hsl);
  const spread = Math.max(a.r, a.g, a.b) - Math.min(a.r, a.g, a.b);
  // Neutral presets (including near-white foreground in dark theme) retain the original ivory.
  const strength = valid && spread > .035 ? Math.min(1, hsl.s * 1.65) : 0;
  glazes.forEach((key, index) => {
    const m = materials[key], clay = new Color(porcelain[theme][index]);
    // Preserve the material's relative lightness and separate the muzzle/tip from the body
    // instead of multiplying the entire lit portrait, eyes included, by one solid colour.
    if (strength) {
      const h = {h:0,s:0,l:0}; clay.getHSL(h);
      const tinted = new Color().setHSL(hsl.h, Math.min(.82, hsl.s * .82), h.l);
      clay.lerp(tinted, strength * tintStrength[index]);
    }
    m.color.copy(clay);
  });
}

export function createKitsunMaterials(theme: KitsunAvatarProps["theme"], accent: string): KitsunMaterials {
  const nap = makeNapTexture();
  const fleece = (label: string, roughness: number, strength: number, sheen: number) => {
    const m=new MeshPhysicalMaterial({ name:"Kitsun "+label, color:0xffffff,
      metalness:0, roughness, ior:1.28, specularIntensity:.17, clearcoat:0,
      sheen, sheenRoughness:.84, sheenColor:new Color("#f0cfae"),
    });
    attachMatteNap(m,nap,strength);
    return m;
  };
  const result: KitsunMaterials = {
    fur: fleece("velvety ivory", .87, 1, .40), cheek: fleece("brushed cheek", .88, 1, .40),
    muzzle: fleece("soft muzzle", .91, .55, .28), chest: fleece("brushed creamy ruff", .89, 1, .43),
    tailTip: fleece("swept ivory plume", .86, 1, .45), earInner: fleece("warm microfibre ear", .93, .63, .21),
    eye: new MeshPhysicalMaterial({ name:"Kitsun polished obsidian", color:"#30241e", roughness:.38, metalness:0, clearcoat:.045, clearcoatRoughness:.35, ior:1.40, specularIntensity:.25 }),
    pupil: new MeshStandardMaterial({ name:"Kitsun upper lash", color:"#2a201b", roughness:.61 }),
    nose: new MeshPhysicalMaterial({ name:"Kitsun nose", color:"#392c26", roughness:.46, clearcoat:.18, clearcoatRoughness:.3 }),
    crease: new MeshStandardMaterial({ name:"Kitsun gentle lip parting", color:"#947b64", roughness:.88 }),
  };
  // The six glazes share this one generated tile; its GPU allocation follows the rig.
  result.fur.addEventListener("dispose",()=>nap.dispose());
  updateKitsunMaterials(result, theme, accent);
  return result;
}

// Bake diffuse *contact* shade on the actual sculpture, once, in its rest pose.
// This gives the ear folds, tail/body overlap and the chin a soft penumbra even on
// tiny mobile canvases, without a screen-space filter or an extra render pass/frame.
export function bakeKitsunContact(root:Group, materials:KitsunMaterials) {
  const size=60, cell=.049, inv=1/cell, voxels=new Uint8Array(size*size*size);
  const x0=-1.42,y0=-1.19,z0=-1.4;
  const cellIndex=(x:number,y:number,z:number)=>{
    const a=Math.floor((x-x0)*inv), b=Math.floor((y-y0)*inv), c=Math.floor((z-z0)*inv);
    return a>=0&&b>=0&&c>=0&&a<size&&b<size&&c<size?a+size*(b+size*c):-1;
  };
  root.updateMatrixWorld(true);
  const meshes:Mesh[]=[], p=new Vector3(), q=new Vector3(), n=new Vector3(), normalM=new Matrix3();
  root.traverse(o=>{if(o instanceof Mesh)meshes.push(o);});
  const clay=new Set<Material>(glazes.map(k=>materials[k]));
  for(const m of meshes) {
    const pos=m.geometry.getAttribute("position");
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld);
      const ix=cellIndex(p.x,p.y,p.z); if(ix>=0)voxels[ix]=1;
    }
  }
  const rays:number[][]=[];
  for(let i=0;i<44;i++){
    const y=1-2*(i+.5)/44, r=Math.sqrt(1-y*y),a=2.39996323*i;
    rays.push([r*Math.cos(a),y,r*Math.sin(a)]);
  }
  const done=new Set();
  for(const m of meshes) {
    const geo=m.geometry;
    const mats=Array.isArray(m.material)?m.material:[m.material];
    if(!mats.every(mat=>clay.has(mat))||done.has(geo))continue;
    done.add(geo);
    const pos=geo.getAttribute("position"),normal=geo.getAttribute("normal");
    normalM.getNormalMatrix(m.matrixWorld);
    const shade=new Float32Array(pos.count);
    const distances=[.075,.115,.165,.225,.295,.375,.465,.585];
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld);n.fromBufferAttribute(normal,i).applyNormalMatrix(normalM);
      q.copy(p).addScaledVector(n,.034);
      let hit=0,total=0;
      for(const [x,y,z] of rays){
        const bright=x*n.x+y*n.y+z*n.z;if(bright<.10)continue;total+=bright;
        for(const d of distances) {
          const index=cellIndex(q.x+x*d,q.y+y*d,q.z+z*d);
          if(index>=0&&voxels[index]){hit+=bright*(1-d*.81);break;}
        }
      }
      shade[i]=total?Math.min(.83,hit/total):0;
    }
    const idx=geo.index;
    if(idx)for(let pass=0;pass<2;pass++){
      const sum=new Float32Array(pos.count), count=new Uint16Array(pos.count);
      for(let j=0;j<idx.count;j+=3){
        const a=idx.getX(j),b=idx.getX(j+1),c=idx.getX(j+2);
        sum[a]+=shade[b]+shade[c];sum[b]+=shade[a]+shade[c];sum[c]+=shade[a]+shade[b];
        count[a]+=2;count[b]+=2;count[c]+=2;
      }
      for(let i=0;i<shade.length;i++) if(count[i])shade[i]=shade[i]*.36+sum[i]/count[i]*.64;
    }
    const color=new Float32Array(pos.count*3);
    for(let i=0;i<shade.length;i++){
      const s=shade[i];color[i*3]=1-.76*s;color[i*3+1]=1-.88*s;color[i*3+2]=1-.97*s;
    }
    geo.setAttribute("color",new Float32BufferAttribute(color,3));
    for(const mat of mats)mat.vertexColors=true;
  }
}
