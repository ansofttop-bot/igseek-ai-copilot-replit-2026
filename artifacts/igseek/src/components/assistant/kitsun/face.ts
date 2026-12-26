import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import type { KitsunFaceRig, KitsunMaterials } from "./types";

const TAU = Math.PI * 2;
type P = readonly [number, number, number];

/** A surface of closed rings (without a duplicate UV seam). Poles are singles, not zero-area quads. */
function shell(
  rows: number,
  slices: number,
  point: (t: number, a: number) => P,
  flip = false,
) {
  const pos: number[] = [],
    idx: number[] = [];
  const tri = (a: number, b: number, c: number) => {
    idx.push(a, flip ? c : b, flip ? b : c);
  };
  pos.push(...point(0, 0));
  for (let j = 1; j < rows; j++)
    for (let i = 0; i < slices; i++)
      pos.push(...point(j / rows, (TAU * i) / slices));
  const last = pos.length / 3;
  pos.push(...point(1, 0));
  for (let i = 0; i < slices; i++) {
    const next = (i + 1) % slices;
    tri(0, 1 + next, 1 + i);
    for (let j = 0; j < rows - 2; j++) {
      const k = 1 + j * slices;
      tri(k + i, k + next, k + slices + next);
      tri(k + i, k + slices + next, k + slices + i);
    }
    tri(last - slices + i, last - slices + next, last);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function form(name: string, geometry: BufferGeometry, material: Material) {
  const m = new Mesh(geometry, material);
  m.name = name;
  return m;
}

const EYE_X = 0.231,
  EYE_Y = 0.057,
  EYE_WIDTH = 0.139,
  EYE_HEIGHT = 0.098;
const eyeSlope = (u: number) => 0.029 * u;
const eyeRoundness = (u: number) => (1 + 0.14 * u) * (1 - 0.31 * u * u);

function baseSkinZ(x: number, y: number) {
  // At the eyes and muzzle, the tapers of the cranial mesh are nearly
  // ellipsoidal. Seat the cornea/lid relief to that exact curved surface,
  // rather than adding a mostly spherical eye to its tangent plane.
  const v = y / 0.491,
    r = Math.sqrt(Math.max(0, 1 - v * v));
  const pad = bell((v + 0.28) / 0.34),
    upperLock = bell((v + 0.29) / 0.137),
    lowerLock = bell((v + 0.565) / 0.116);
  const halfWidth =
    (0.553 - 0.005 * v + 0.019 * bell((v + 0.24) / 0.38)) * Math.pow(r, 0.94);
  let u = Math.min(1, Math.abs(x) / halfWidth);
  for (let i = 0; i < 5; i++) {
    u = Math.min(
      1,
      Math.abs(x) /
        Math.max(
          0.001,
          halfWidth +
            Math.pow(u, 5.4) *
              r *
              (0.028 * pad +
                0.126 * upperLock +
                0.211 * lowerLock -
                0.023 * bell((v + 0.426) / 0.069)),
        ),
    );
  }
  const front = Math.sqrt(Math.max(0, 1 - u * u)),
    cos = front;
  return (
    0.004 -
    0.022 * v +
    (0.502 + 0.012 * Math.max(0, -v)) * Math.pow(r, 1.02) * cos +
    front * u * u * (0.064 * pad + 0.012 * bell((v - 0.18) / 0.24)) +
    front *
      Math.pow(u, 1.8) *
      (0.046 * bell((v + 0.29 - 0.11 * (1 - u)) / 0.18) +
        0.024 * bell((v + 0.565 - 0.105 * (1 - u)) / 0.16)) -
    0.035 * Math.pow(u, 6.4) * r * (upperLock + lowerLock)
  );
}
function skinZ(x: number, y: number) {
  const b = baseSkinZ(x, y);
  return b + kitsunMuzzleRelief(x, y, b);
}
function eyeSurface(u: number, v: number, depth: number): P {
  const x = EYE_WIDTH * u;
  const y = eyeSlope(u) + EYE_HEIGHT * v * eyeRoundness(u);
  return [x, y, skinZ(EYE_X + x, EYE_Y + y) - 0.459 - 0.0018 + 0.025 * depth];
}

/** Tapered undercuts/ridges: solid rounded sections shrink smoothly into the skin at both ends. */
function ridge(
  sections: number,
  at: (t: number) => Vector3,
  width: (t: number) => number,
  depth = 1,
) {
  return shell(sections, 8, (t, a) => {
    const p = at(t);
    const tangent = at(Math.min(1, t + 0.002))
      .sub(at(Math.max(0, t - 0.002)))
      .normalize();
    const r = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.56) * width(t);
    const side = new Vector3(-tangent.y, tangent.x, 0).normalize();
    const front = new Vector3().crossVectors(tangent, side).normalize();
    p.addScaledVector(side, r * Math.cos(a)).addScaledVector(
      front,
      r * depth * Math.sin(a),
    );
    return [p.x, p.y, p.z];
  });
}

const ease = (n: number) => {
  const t = Math.min(1, Math.max(0, n));
  return t * t * (3 - 2 * t);
};
const bell = (n: number) => Math.exp(-n * n);

/** The muzzle is molded into the cranial mesh itself, rather than a light-coloured oval
 * glued to the face. Both nose bridge and soft lateral lip pads blend to zero at their edge. */
export function kitsunMuzzleRelief(x: number, y: number, z: number) {
  if (z <= 0.26) return 0;
  // The upper orbital hood grows from the face. It remains in place when the
  // pupil blinks; in raking light the lid reads as a soft fold, not an eyebrow.
  const u = (Math.abs(x) - EYE_X) / EYE_WIDTH;
  const arc = Math.sqrt(Math.max(0, 1 - u * u));
  const midY = EYE_Y + eyeSlope(u);
  const top = midY + arc * EYE_HEIGHT * eyeRoundness(u);
  const bottom = midY - arc * EYE_HEIGHT * eyeRoundness(u);
  const soften = ease((1.19 - Math.abs(u)) / 0.24);
  const hood = 0.042 * bell((y - top - 0.03) / 0.047);
  const lower = 0.014 * bell((y - bottom + 0.015) / 0.038);
  const hollow = -0.011 * bell((y - midY) / 0.056) * bell(u / 0.86);
  const orbit = (hood + lower + hollow) * soften * ease((z - 0.26) / 0.14);
  if (y >= 0.025 || y <= -0.34 || Math.abs(x) >= 0.31) return orbit;
  const edge =
    ease((z - 0.26) / 0.15) *
    ease((0.025 - y) / 0.072) *
    ease((y + 0.34) / 0.06) *
    ease((0.31 - Math.abs(x)) / 0.06);
  const bridge = 0.097 * bell(x / 0.128) * bell((y + 0.105) / 0.111);
  const pads =
    0.034 *
    (bell((x - 0.068) / 0.083) + bell((x + 0.068) / 0.083)) *
    bell((y + 0.145) / 0.078);
  const dimples =
    -0.006 * bell((Math.abs(x) - 0.071) / 0.027) * bell((y + 0.145) / 0.024);
  return orbit + edge * (bridge + pads + dimples);
}

export function createKitsunFace(materials: KitsunMaterials): KitsunFaceRig {
  const face = new Group();
  face.name = "Kitsun · face";

  const irisColors: number[] = [];
  const eyeLens = shell(20, 40, (t, a) => {
    const r = Math.sin(Math.PI * t);
    // Warm graphite at the limbus, a deep pupil and a little transmitted amber
    // under the iris (under the same smooth, continuous clearcoat surface).
    const v = r * Math.sin(a),
      u = r * Math.cos(a);
    const pupilRadius = Math.hypot(u * 1.1, (v - 0.07) * 0.96);
    const outerIris = 1 - 0.7 * ease((r - 0.78) / 0.22);
    const iris = ease((pupilRadius - 0.47) / 0.23) * outerIris;
    const theta = Math.atan2(v - 0.07, u);
    const ray =
      0.92 +
      0.05 * Math.sin(theta * 23 + pupilRadius * 7) +
      0.035 * Math.sin(theta * 37 - pupilRadius * 11);
    const amber = iris * (1.12 - 0.63 * v) * ray;
    irisColors.push(
      0.34 + 0.94 * amber,
      0.34 + 0.88 * amber,
      0.34 + 0.77 * amber,
    );
    return eyeSurface(r * Math.cos(a), r * Math.sin(a), -Math.cos(Math.PI * t));
  });

  eyeLens.setAttribute("color", new Float32BufferAttribute(irisColors, 3));
  materials.eye.vertexColors = true;

  // One continuous swept upper lip around the cornea ending in the fine outer canthus.
  const upperLidPath = (t: number) => {
    const a = Math.PI * (1 - t);
    const u = Math.cos(a),
      v = Math.sin(a);
    const q = eyeSurface(u, v, 0);
    return new Vector3(q[0] + 0.009 * t ** 5, q[1] + 0.0007, q[2] + 0.0048);
  };
  // The fine outer canthus is cast in dark clay, flush with the glossy iris.
  const upperLid = ridge(30, upperLidPath, (t) => 0.0038 + 0.0046 * t, 0.65);
  const browFold = ridge(
    32,
    (t) => {
      const p = upperLidPath(t),
        w = Math.sin(Math.PI * t);
      p.y += 0.008 * w;
      p.z = skinZ(EYE_X + p.x, EYE_Y + p.y) - 0.459 + 0.0012;
      return p;
    },
    (t) => 0.011 + 0.002 * Math.sin(Math.PI * t),
    0.55,
  );
  const lowerLid = ridge(
    24,
    (t) => {
      const a = Math.PI * (1 - t),
        u = Math.cos(a),
        v = -Math.sin(a),
        q = eyeSurface(u, v, 0);
      return new Vector3(q[0], q[1] - 0.001, q[2] + 0.0015);
    },
    () => 0.0034,
    0.72,
  );

  // The reference has a small studio-window reflection, not a white cartoon sclera.
  // Bake one quiet reflection into each lens so it remains readable on low-GPU devices.
  const glintMaterial = new MeshBasicMaterial({
    color: new Color(0.93, 0.884, 0.821),
    toneMapped: false,
  });
  const pointLightGeo = new SphereGeometry(1, 14, 10);
  const makeEye = (side: -1 | 1) => {
    const eye = new Group();
    eye.name = side === -1 ? "Kitsun · left eye" : "Kitsun · right eye";
    eye.position.set(side * EYE_X, EYE_Y, 0.459);
    // Keep side reflection inside a separate child: motion can reset eye.scale to (1, blink, 1).
    const mirror = new Group();
    mirror.scale.x = side;
    const lens = form("obsidian cornea", eyeLens, materials.eye);
    const rim = form("tapered upper eyelid", upperLid, materials.pupil);
    const fold = form("sculpted outer lid fold", browFold, materials.fur);
    mirror.add(
      lens,
      rim,
      fold,
      form("lower tear rim", lowerLid, materials.cheek),
    );
    const u = -side * 0.29,
      v = 0.36;
    const [x, y, z] = eyeSurface(u, v, Math.sqrt(1 - u * u - v * v));
    const reflection = form("corneal catchlight", pointLightGeo, glintMaterial);
    reflection.position.set(x, y, z + 0.0013);
    reflection.scale.set(0.0148, 0.0189, 0.0019);
    reflection.rotation.x = -0.2;
    reflection.rotation.y = 0.32;
    reflection.rotation.z = 0.24 * side;
    mirror.add(reflection);
    eye.add(mirror);
    face.add(eye);
    return eye;
  };
  const leftEye = makeEye(-1),
    rightEye = makeEye(1);

  const nose = form(
    "soft triangular rhinarium with two lateral dimples",
    shell(
      22,
      42,
      (t, a) => {
        const lat = (t - 0.5) * Math.PI,
          r = Math.cos(lat),
          y = Math.sin(lat);
        const x = r * Math.cos(a) * (0.058 + 0.017 * y),
          z = r * Math.sin(a);
        const dimple =
          z > 0
            ? 0.0045 *
              Math.exp(
                -(
                  (Math.abs(x) - 0.038) ** 2 / 0.000065 +
                  (y - 0.04) ** 2 / 0.12
                ),
              )
            : 0;
        return [x, -0.092 + 0.037 * y, 0.615 + 0.025 * z + 0.004 * y - dimple];
      },
      true,
    ),
    materials.nose,
  );
  face.add(nose);
  // Follow the actual model surface so the little parted smile is a physical undercut,
  // not two painted arcs hovering above the snout. The morph pivot is at the lip centre.
  const mouth = new Group();
  mouth.name = "Kitsun · smile";
  mouth.position.set(0, -0.165, 0.594);
  for (const sign of [-1, 1]) {
    const path = (t: number) => {
      const x = sign * 0.073 * t,
        y = -0.153 - 0.009 * Math.sin(Math.PI * t) + 0.01 * t;
      return new Vector3(x, y, skinZ(x, y) + 0.0018).sub(mouth.position);
    };
    mouth.add(
      form(
        "soft lip parting",
        ridge(19, path, () => 0.00225, 0.6),
        materials.crease,
      ),
    );
  }
  const centre = (t: number) => {
    const y = -0.126 - 0.027 * t;
    return new Vector3(0, y, skinZ(0, y) + 0.0005).sub(mouth.position);
  };
  mouth.add(
    form(
      "philtrum",
      ridge(8, centre, () => 0.00165, 0.56),
      materials.crease,
    ),
  );
  face.add(mouth);
  return { face, leftEye, rightEye, mouth };
}
