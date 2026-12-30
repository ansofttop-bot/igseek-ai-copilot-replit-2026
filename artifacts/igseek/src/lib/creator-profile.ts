import {safeCreatorImage} from "./creator-personalization";

export type CreatorProfile = {
  name: string;
  bio: string;
  color: string;
  avatar: string | null;
  emoji: string | null;
  status: string | null;
};
export const initialProfile: CreatorProfile = {
  name: "IGseek", bio: "", color: "#cc5439", avatar: null, emoji: null, status: null
};

// Only public display fields cross this boundary. Authority and the medal
// are resolved independently on the server, never stored in display JSON.
export function readCreatorProfile(input: unknown): CreatorProfile | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const v = input as Record<string,unknown>;
  if (Object.keys(v).some(k => !Object.hasOwn(initialProfile,k))) return null;
  if (typeof v.name !== "string" || !v.name.trim() || v.name.length>48 ||
      typeof v.bio !== "string" || v.bio.length>180 ||
      /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v.name + v.bio) ||
      typeof v.color !== "string" || !/^#[a-f0-9]{6}$/i.test(v.color)) return null;
  const avatar = safeCreatorImage(v.avatar,200000);
  const emoji = safeCreatorImage(v.emoji,200000);
  const status = safeCreatorImage(v.status,200000);
  if (v.avatar !== avatar || v.emoji !== emoji || v.status !== status) return null;
  return {name:v.name.trim(),bio:v.bio.trim(),color:v.color,avatar,emoji,status};
}
