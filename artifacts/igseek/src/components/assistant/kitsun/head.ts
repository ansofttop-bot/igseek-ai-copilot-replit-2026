import {
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  Group,
  Mesh,
  Vector3,
} from "three";
import { kitsunMuzzleRelief } from "./face";
import type { KitsunHeadRig, KitsunMaterials } from "./types";

const TAU = Math.PI * 2;
const bell = (value: number, width: number) => Math.exp(-((value / width) ** 2));
const ease = (n: number) => {
  const t = Math.max(0, Math.min(1, n)); return t * t * (3 - 2 * t);
};

/** Hand-groomed low relief, continuous in three dimensions. The two large cheek
 * locks lead the eye from the face outward/upward; very restrained shorter
 * strokes support them. The strokes fade completely before the orbital hood. */
function cheekFlow(x: number, y: number, sin: number, cos: number) {
  const ax = Math.abs(x), u = Math.max(0, Math.min(1, (ax - .350) / .345));
  const mask = ease((ax - .350) / .065) *
    ease((.045 - y) / .06) * ease((y + .44) / .11);
  const a = -.195 + .027 * u + .120 * u * u;
  const b = -.307 + .045 * u + .111 * u * u;
  const plume = .023 * bell(y - a, .043) + .019 * bell(y - b, .053);
  const crease = .008 * bell(y - (a - .047 + .011 * u), .017);
  const down = .006 * bell(y - (b - .063 + .017 * u), .024);
  const fine = .0052 * bell(y - (a + .066 + .024 * u), .026) *
    ease((u - .25) / .31) * ease((1 - u) / .18);
  const sculpt = mask * (plume - crease + down + fine);
  // A low raised seam from the auricular roots follows the dome. It reads as
  // a soft swept tuft, not a row of separate decoration on the forehead.
  const crown = .006 * bell(y - (.42 - .30 * u * u), .041) *
    ease((ax - .29) / .15) * ease((y - .14) / .12);
  return {
    x: Math.sign(x) * Math.abs(sin) * (.44 * sculpt + crown),
    z: Math.max(0, cos) * (sculpt + .5 * crown),
  };
}

/**
 * A single continuous clay surface for the cranial dome, zygomatic pads, chin
 * and swept cheek locks. +Z is the face; v is the sine of the latitude.
 * The lock tips double back very slightly rather than ending in round bumps.
 */
function sculpt(v: number, azimuth: number): [number, number, number] {
  const section = Math.sqrt(Math.max(0, 1 - v * v));
  const sin = Math.sin(azimuth);
  const cos = Math.cos(azimuth);
  const side = Math.abs(sin);
  const front = Math.max(0, cos);
  const width = (.553 - .005 * v + .019 * bell(v + .24, .38)) * section ** .94;
  const depth = (.502 + .012 * Math.max(0, -v)) * section ** 1.02;
  const pad = bell(v + .28, .34);
  const upperLock = bell(v + .29, .137);
  const lowerLock = bell(v + .565, .116);
  const sweep = side ** 6.4;
  // A convex forehead, a full rear cranium, and the softly forward chin.
  const x = width * sin + Math.sign(sin) * sweep * section *
    (.028 * pad + .126 * upperLock + .211 * lowerLock - .023 * bell(v + .426, .069));
  const y = .491 * v + sweep * section *
    (.115 * upperLock + .119 * lowerLock) +
    side ** 19 * (.052 * upperLock ** 2 + .029 * lowerLock ** 2);
  const z = .004 - .022 * v + depth * cos +
    front * side ** 2 * (.064 * pad + .012 * bell(v - .18, .24)) +
    front * side ** 1.8 * (.046 * bell(v + .29 - .11 * (1 - side), .18) +
      .024 * bell(v + .565 - .105 * (1 - side), .16)) -
    .035 * sweep * section * (upperLock + lowerLock);
  const flow = cheekFlow(x, y, sin, cos);
  return [x + flow.x, y, z + flow.z + kitsunMuzzleRelief(x, y, z)];
}

function skullGeometry() {
  const rows = 82, sectors = 88;
  const pos: number[] = [], idx: number[] = [];
  pos.push(...sculpt(-1, 0));
  for (let j = 1; j < rows; j++) {
    const v = Math.sin((j / rows - .5) * Math.PI);
    for (let i = 0; i < sectors; i++) pos.push(...sculpt(v, TAU * i / sectors));
  }
  const top = pos.length / 3;
  pos.push(...sculpt(1, 0));
  const ring = (j: number, i: number) => 1 + (j - 1) * sectors + (i % sectors);
  for (let i = 0; i < sectors; i++) {
    idx.push(0, ring(1, i + 1), ring(1, i));
    for (let j = 1; j < rows - 1; j++) {
      const a = ring(j, i), b = ring(j, i + 1);
      const c = ring(j + 1, i), d = ring(j + 1, i + 1);
      idx.push(a, b, d, a, d, c);
    }
    idx.push(ring(rows - 1, i), ring(rows - 1, i + 1), top);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return geometry;
}

// Outer auricle traced from the folded root, following the rounded inner rim,
// the backward-leaning pointed apex and convex outer edge, then back to root.
const contourPoints = [
  [-.180, -.025], [-.172, .120], [-.125, .275], [-.040, .424],
  [.067, .533], [.126, .585], [.148, .598], [.169, .595], [.188, .561],
  [.222, .417], [.235, .265], [.214, .102], [.132, -.021],
  [.009, -.079], [-.105, -.065],
];

function earGeometry(side: number) {
  const curve = new CatmullRomCurve3(
    contourPoints.map(([x, y]) => new Vector3(x, y, 0)),
    true, "centripetal",
  );
  const segments = 68;
  const outline = Array.from({ length: segments }, (_, i) => curve.getPointAt(i / segments));
  const cx = .031, cy = .211;
  const xyz: number[] = [], ids: number[] = [];
  const geo = new BufferGeometry();
  // Shape the whole auricle as a shell: recessed concha, rolled lip, then a
  // domed reverse. Both sides share the boundary vertices and their normals.
  function vert(x: number, y: number, localDepth: number) {
    xyz.push(side * x, y, localDepth - .12 * y - .125 * x);
    return xyz.length / 3 - 1;
  }
  function triangle(a: number, b: number, c: number) {
    if (side > 0) ids.push(a, c, b); else ids.push(a, b, c);
  }
  let last: number[] | null = null;
  let previousMaterial = 1, groupStart = 0;
  const groupTo = (m: number) => {
    if (m === previousMaterial) return;
    if (ids.length > groupStart) geo.addGroup(groupStart, ids.length - groupStart, previousMaterial);
    previousMaterial = m; groupStart = ids.length;
  };
  const concha = vert(cx, cy, -.040);
  const frontRings = [
    // normalized outline radius, front depth, material of strip ending here
    [.075,-.038,1], [.15,-.037,1], [.23,-.034,1], [.31,-.030,1],
    [.39,-.025,1], [.47,-.017,1], [.55,-.006,1], [.63,.008,1],
    [.70,.024,1], [.756,.040,1], [.8,.056,1], [.838,.074,1],
    [.866,.090,0], [.898,.101,0], [.926,.103,0], [.951,.098,0],
    [.972,.085,0], [.988,.066,0], [1,.041,0],
  ];
  function buildRing(rad: number, depth: number, anterior: boolean) {
    return outline.map(p => {
      const x = cx + (p.x - cx) * rad, y = cy + (p.y - cy) * rad;
      // The soft ridge above the ear root is sculpted into the bowl itself.
      // It deliberately fades near the lip rather than piercing the shell.
      const rootFold = .016 * bell(y - (.081 + .16 * (x - cx)), .032) *
        bell(x - .041, .082);
      // The bowl's antihelix rolls inward on one edge and opens toward its tip.
      // Fade to zero at the shared boundary and at the centre, where rings meet.
      const innerX = .104 - .16 * y + .14 * (y - .20) ** 2;
      const canal = .010 * bell(x - innerX, .023) *
        bell(y - .236, .145) - .006 * bell(x - (innerX - .035), .029) *
        bell(y - .274, .113);
      const ridge = anterior
        ? (rootFold + canal) * ease(rad / .28) * ease((.92-rad)/.35)
        : -.008 * bell(x - .045 + y * .11, .069) *
          bell(y - .245, .198) * ease(rad / .2) * ease((1-rad)/.30);
      // The soft rolled rim is fuller near the root/outer edge and elegant at
      // the rounded apex. A shallow saddle runs up the backward-facing shell.
      const thin = 1 - .41 * Math.max(0, (y - .29) / .32);
      const rimR = .008 * bell(rad-.91,.096) * bell(y-.218,.190) *
        (x > cx ? 1 : .45);
      return vert(x, y, depth * thin + ridge + (anterior ? rimR : -rimR));
    });
  }
  function join(ring: number[]) {
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      if (last) {
        triangle(last[i], ring[i], ring[j]);
        triangle(last[i], ring[j], last[j]);
      } else {
        triangle(concha, ring[i], ring[j]);
      }
    }
    last = ring;
  }
  for (const [radius, depth, material] of frontRings) {
    groupTo(material);
    join(buildRing(radius, depth, true));
  }
  for (const [radius, depth] of [
    [.998,.019], [.986,-.008], [.952,-.045], [.883,-.080],
    [.74,-.114], [.56,-.130], [.32,-.140], [.14,-.143],
  ]) join(buildRing(radius, depth, false));
  const back = vert(cx, cy, -.144);
  const end = last! as number[];
  for (let i = 0; i < segments; i++) triangle(end[i], back, end[(i + 1) % segments]);
  geo.addGroup(groupStart, ids.length - groupStart, previousMaterial);
  geo.setAttribute("position", new Float32BufferAttribute(xyz, 3));
  geo.setIndex(ids);
  geo.computeVertexNormals();
  return geo;
}

// Two tapered curls grow from the ear root into the bowl. Real curved solids,
// rather than a texture: the catchlight and silhouette survive a head turn.
function earCurls(side: number) {
  const pos: number[] = [], idx: number[] = [];
  for (const [ox, oy, length, rise, droop, width, thickness] of [
    [-.162, .064, .213, .216, .098, .054, .026],
    [-.147, .013, .170, .170, .082, .041, .021],
  ]) {
    const start = pos.length / 3, cuts = 23, circumference = 16;
    for (let j = 0; j <= cuts; j++) {
      const t = j / cuts;
      const shape = Math.max(.009, Math.sin(Math.PI * t ** .66)) ** .70;
      const x = ox + length * t;
      const y = oy + rise * (2 * t - t * t) - droop * t * t;
      const dx = length, dy = 2 * rise * (1 - t) - 2 * droop * t;
      const norm = Math.hypot(dx, dy), zx = -dy / norm, zy = dx / norm;
      // The base is deliberately buried in both the root and the ivory rim.
      const z = .032 + .032 * Math.sin(Math.PI * t) - .034 * t;
      for (let i = 0; i < circumference; i++) {
        const a = TAU * i / circumference, spread = width * shape * Math.cos(a);
        const u = x + zx * spread, v = y + zy * spread;
        pos.push(side * u, v, z + thickness * shape * Math.sin(a) - .12 * v - .125 * u);
      }
    }
    const emit = (a: number, b: number, c: number) => {
      if (side > 0) idx.push(a,c,b); else idx.push(a,b,c);
    };
    for (let j = 0; j < cuts; j++) for (let i = 0; i < circumference; i++) {
      const a = start + j * circumference + i;
      const b = start + j * circumference + (i + 1) % circumference;
      emit(a,a + circumference,b + circumference);
      emit(a,b + circumference,b);
    }
    for (let i = 1; i < circumference - 1; i++) {
      emit(start,start + i,start + i + 1);
      const end = start + cuts * circumference; emit(end,end + i + 1,end + i);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position",new Float32BufferAttribute(pos,3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

export function createKitsunHead(materials: KitsunMaterials): KitsunHeadRig {
  const head = new Group();
  head.name = "Kitsun • sculpted head";
  head.position.set(0, .46, .08);
  const skull = new Mesh(skullGeometry(), materials.fur);
  skull.name = "Kitsun • forehead, cheeks and chin";
  head.add(skull);
  const makeEar = (side: number) => {
    const ear = new Group();
    ear.name = side < 0 ? "Kitsun • left ear pivot" : "Kitsun • right ear pivot";
    ear.position.set(side * .355, .328, -.095);
    const auricle = new Mesh(earGeometry(side), [materials.fur, materials.earInner]);
    auricle.name = "Kitsun • sculpted auricle and inner bowl";
    const curls = new Mesh(earCurls(side), materials.cheek);
    curls.name = "Kitsun • ear-root curls";
    ear.add(auricle, curls);
    head.add(ear);
    return ear;
  };
  return { head, leftEar: makeEar(-1), rightEar: makeEar(1) };
}
