import type { Group, MeshStandardMaterial, MeshPhysicalMaterial } from "three";

export type KitsunState = "idle" | "listening" | "thinking" | "working" | "search" | "speaking" | "success" | "error";
export interface KitsunMaterials {
  fur: MeshStandardMaterial;
  cheek: MeshStandardMaterial;
  muzzle: MeshStandardMaterial;
  chest: MeshStandardMaterial;
  tailTip: MeshStandardMaterial;
  earInner: MeshStandardMaterial;
  eye: MeshPhysicalMaterial;
  pupil: MeshStandardMaterial;
  nose: MeshStandardMaterial;
  crease: MeshStandardMaterial;
}
export interface KitsunHeadRig {
  head: Group; leftEar: Group; rightEar: Group;
}
export interface KitsunBodyRig {
  body: Group; tail: Group; tailTip?: Group;
}
export interface KitsunFaceRig {
  face: Group; leftEye: Group; rightEye: Group; mouth?: Group;
}
export interface KitsunRig extends KitsunHeadRig, KitsunBodyRig, KitsunFaceRig { root: Group }
export interface KitsunAvatarProps {
  state: KitsunState;
  motion: boolean;
  color: string;
  theme: "dark" | "light";
  gesture?: number;
  /** Real, granular activity for the reference portrait, never a progress signal. */
  cue?: import("../AssistantFoxMascot").FoxActivityState;
}
