import {
  BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Group, Mesh, Vector3,
} from "three";
import type { KitsunBodyRig, KitsunMaterials } from "./types";

const TAU = Math.PI * 2;
const bell = (d: number, w: number) => Math.exp(-((d / w) ** 2));
const angleDist = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
type XYZ = [number, number, number];
type Surface = (u: number, angle: number) => XYZ;

/** Closed circular sections with a shared seam and one vertex at each pole.
 * The pole rings use small angular increments in u so even the pointed ends
 * have continuous, well-conditioned highlights at avatar size. */
function shell(rows: number, sides: number, sample: Surface): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  pos.push(...sample(0, 0));
  for (let j = 1; j < rows; j++) {
    const u = .64*(j/rows) + .36*(.5 - .5*Math.cos(Math.PI*j/rows));
    for (let i = 0; i < sides; i++) pos.push(...sample(u, TAU * i / sides));
  }
  const last = pos.length / 3;
  pos.push(...sample(1, 0));
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides;
    idx.push(0, 1 + next, 1 + i);
    for (let j = 0; j < rows - 2; j++) {
      const row = 1 + j * sides;
      const a = row+i, b = row+next, c = a+sides, d = b+sides;
      idx.push(a,b,c, b,d,c);
    }
    const end = last - sides;
    idx.push(end+i, end+next, last);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
  return geo;
}

// Stations: u, X center, Y, Z center, half width, half depth.
// Monotone cubic interpolation through the artist's sections: no pinched
// neck seam, angular block transitions, or overshoot into negative radii.
type Station = [number, number, number, number, number, number];
function profile(knots: Station[], u: number): number[] {
  let i = 0;
  while (i < knots.length-2 && u > knots[i+1][0]) i++;
  const a = knots[i], b = knots[i+1], h = b[0]-a[0], t = (u-a[0])/h, t2=t*t, t3=t2*t;
  const tangent = (k: number, axis: number) => {
    const l = Math.max(0,k-1), r = Math.min(knots.length-1,k+1);
    const mid = knots[k];
    const dL = k === 0 ? 0 : (mid[axis]-knots[l][axis])/(mid[0]-knots[l][0]);
    const dR = r === k ? 0 : (knots[r][axis]-mid[axis])/(knots[r][0]-mid[0]);
    if (k === 0) return dR;
    if (r === k) return dL;
    return dL*dR > 0 ? 2*dL*dR/(dL+dR) : 0;
  };
  return [1,2,3,4,5].map(k => (2*t3-3*t2+1)*a[k]+(t3-2*t2+t)*h*tangent(i,k)
    +(-2*t3+3*t2)*b[k]+(t3-t2)*h*tangent(i+1,k));
}

const torso: Station[] = [
  [0,-.045,-.912,-.064,0,0],[.056,-.045,-.902,-.062,.279,.220],
  [.15,-.045,-.858,-.061,.406,.321],[.31,-.047,-.705,-.075,.474,.354],
  [.45,-.044,-.530,-.081,.455,.352],[.60,-.038,-.356,-.066,.379,.337],
  [.76,-.029,-.168,-.030,.296,.278],[.88,-.011,-.014,.028,.239,.216],
  [.965,.004,.100,.062,.197,.167],[1,.009,.147,.072,0,0],
];

const foreleg: Station[] = [
  [0,0,-.911,.354,0,0],[.045,.001,-.905,.361,.070,.104],
  [.108,.003,-.883,.384,.109,.155],[.176,.002,-.846,.391,.113,.156],
  [.249,-.001,-.802,.365,.096,.124],[.342,-.004,-.755,.324,.074,.090],
  [.443,-.010,-.665,.281,.062,.073],[.56,-.009,-.557,.253,.070,.078],
  [.678,.003,-.424,.223,.090,.105],[.801,.014,-.286,.159,.119,.122],
  [.910,.014,-.166,.087,.108,.099],[1,.009,-.063,.039,0,0],
];

const bib: Station[] = [
  [0,-.093,-.494,.236,0,0],[.085,-.083,-.452,.252,.038,.045],
  [.225,-.061,-.407,.287,.102,.069],[.407,-.003,-.316,.289,.163,.097],
  [.587,.022,-.209,.271,.210,.110],[.76,.014,-.087,.227,.234,.107],
  [.908,-.005,.028,.180,.182,.087],[1,-.005,.107,.120,0,0],
];

const tailPivot = new Vector3(.255,-.523,-.225);
function makeTail() {
  // A single plume, not an array of spheres: it emerges at the rump, rises
  // behind the right shoulder and curls down across the base, clear of the paws.
  const path = new CatmullRomCurve3([
    [.249,-.555,-.247],[.337,-.331,-.278],[.472,-.216,-.216],
    [.572,-.258,-.107],[.618,-.393,.060],[.579,-.549,.248],
    [.458,-.653,.409],[.255,-.769,.510],[-.015,-.892,.521],
    [-.222,-.915,.493],[-.463,-.899,.406],
  ].map(p => new Vector3(...p as XYZ)));
  // Unequal sectional axes make a flattened, ribboned brush rather than a tube.
  const shape: Station[] = [
    [0,0,0,0,0,0],[.058,0,0,0,.108,.125],[.14,0,0,0,.179,.171],
    [.255,0,0,0,.232,.207],[.395,0,0,0,.262,.245],[.52,0,0,0,.252,.252],
    [.64,0,0,0,.204,.186],[.755,0,0,0,.133,.105],
    [.865,0,0,0,.071,.061],[.951,0,0,0,.023,.023],[1,0,0,0,0,0],
  ];
  let prevU = -1;
  const c = new Vector3(), tangent = new Vector3(), face = new Vector3(), lateral = new Vector3();
  let rw = 0, rh = 0;
  return shell(74,58,(u,a) => {
    // All rings use the viewer-facing frame; the centerline is nowhere
    // parallel to +Z. This avoids Frenet twists near the tip inflection.
    if (u !== prevU) {
      prevU = u; path.getPoint(u,c); path.getTangent(u,tangent);
      face.set(0,0,1).addScaledVector(tangent,-tangent.z).normalize();
      lateral.crossVectors(tangent,face).normalize();
      const p=profile(shape,u); rw=p[3]; rh=p[4];
    }
    // Long smooth, stepped locks flow with the curve's local frame. Layered
    // widths and staggered tapered endings make a sculpted plume, not
    // repeated stripes. Each lip belongs to the same watertight surface.
    const soft = (Math.sin(Math.PI * u) ** 2) ** .68;
    const sweep = .33*Math.sin((u-.34)*6.8)+.22;
    const ramp = (start:number, end:number) => {
      const t = Math.max(0,Math.min(1,(u-start)/(end-start)));
      return t*t*(3-2*t);
    };
    const envelope1 = ramp(.21,.33)*(1-ramp(.86,.97))*soft;
    const envelope2 = ramp(.29,.44)*(1-ramp(.74,.94))*soft;
    const envelope3 = ramp(.18,.33)*(1-ramp(.54,.72))*soft;
    const lock = (d:number,width:number,lip:number) => {
      return (bell(d-lip,width*1.9)-.64*bell(d+lip*.30,width*.95));
    };
    const r1 = lock(angleDist(a,sweep+.21),.34,.34)*envelope1;
    const r2 = lock(angleDist(a,sweep-.57-.15*Math.sin(u*5)),.35,.30)*envelope2;
    const r3 = lock(angleDist(a,sweep+.90),.25,-.28)*envelope3;
    const r = .108*r1+.121*r2+.046*r3;
    const cs=Math.cos(a)*(rw+r), sn=Math.sin(a)*(rh+r*.72);
    const x=c.x+face.x*cs+lateral.x*sn, y=c.y+face.y*cs+lateral.y*sn, z=c.z+face.z*cs+lateral.z*sn;
    // Gentle contact compression, continuous in value and slope: the plume
    // sits on the same baseline as the feet, without a flat clipped underside.
    const baseY=y<-.843 ? -.843-.089*Math.tanh((-.843-y)/.089) : y;
    return [x-tailPivot.x,baseY-tailPivot.y,z-tailPivot.z];
  });
}

export function createKitsunBody(materials: KitsunMaterials): KitsunBodyRig {
  const body=new Group(), tail=new Group();
  body.scale.x=1.078; body.name="Kitsun • seated sculpt"; tail.name="Kitsun • brush pivot";
  function add(owner: Group,name: string,geometry: BufferGeometry,material: keyof KitsunMaterials) {
    const m=new Mesh(geometry,materials[material]); m.name=name; owner.add(m);
  }
  add(body,"Plinthless seated body",shell(30,36,(u,a)=>{
    const [x,y,z,rx,rz]=profile(torso,u);
    const s=Math.sin(a), c=Math.cos(a), side=Math.abs(s);
    // Pelvis widens low, chest narrows under the jaws; haunch volume and
    // shallow shoulder furrows are molded into the silhouette in one surface.
    const haunch=1+.095*bell(y+.646,.19)*side**2;
    const separation=.055*bell(y+.426,.21)*bell(side-.588,.15)*Math.max(0,c);
    return [x+rx*s*haunch,y,z+rz*c*(1-separation)
      +.027*bell(y+.650,.17)*side**2*Math.max(0,c) + .049*bell(y+.34,.23)*Math.max(0,c)**4];
  }),"fur");

  for (const sign of [-1,1]) {
    add(body,sign<0?"Near lobed leg and paw":"Far lobed leg and paw",shell(35,42,(u,a)=>{
      const [x,y,z,rx,rz]=profile(foreleg,u);
      const s=Math.sin(a), c=Math.cos(a), front=Math.max(0,c);
      // Three toe lobes, connected to the single carved shoulder surface.
      // Grooves widen softly around the pad and finish high on the foot.
      const toeEnvelope=bell(y+.849,.061)*front**1.0*Math.sin(Math.PI*Math.min(1,u*2.5))**.35;
      const toeLine=.425+.16*bell(y+.797,.065);
      const toes=toeEnvelope*(bell(angleDist(a,toeLine),.205)+bell(angleDist(a,-toeLine),.205));
      const pads=toeEnvelope*(.012*bell(angleDist(a,.77),.43)+.014*bell(a>Math.PI?a-TAU:a,.30)+.012*bell(angleDist(a,-.77),.43));
      return [sign*(.124+.040*u+x)-.156+.105*u+s*(rx-.004*toes),
        y-.009*toes,z+(sign<0?.044:.093)*bell(u-.15,.29)-.006*(1-u)+rz*c-.044*toes+pads];
    }),"fur");
  }
  add(body,"Sculpted cream breast ruff",shell(42,52,(u,a)=>{
    const [x,y,z,rx,rz]=profile(bib,u);
    const c=Math.cos(a), s=Math.sin(a), front=Math.max(0,c);
    const taper=Math.sin(Math.PI*u)**.65*front**1.45;
    // Three rounded downward-swept feathers pressed from the same porcelain.
    // The grooves open at different heights, tapering into the neck.
    const d=s-(-.40+.74*(1-u)**1.6);
    const d2=s-(.44-.34*(1-u)**1.9);
    const e1=.55+.45*bell(u-.43,.25), e2=bell(u-.65,.30);
    const ridge=taper*(e1*(.072*bell(d+.19,.37)-.039*bell(d-.15,.24))
      +e2*(.088*bell(d2+.12,.32)-.046*bell(d2-.11,.22)));
    const tip=taper*bell(u-.30,.20)*front*(-.042*bell(s+.50,.31)+.032*bell(s-.19,.28));
    return [x+rx*s,y+tip,z+rz*c+ridge];
  }),"chest");
  tail.position.copy(tailPivot);
  add(tail,"Continuous folded brush",makeTail(),"tailTip");
  body.add(tail);
  return {body,tail};
}
