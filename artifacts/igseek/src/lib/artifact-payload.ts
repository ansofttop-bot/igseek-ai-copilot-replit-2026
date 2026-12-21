type ArtifactBase = { id: string; title: string; description?: string };
export type Artifact = ArtifactBase & (
  { kind?: undefined; language: string; content: string; byteLength?: undefined } |
  { kind: "workspace_zip"; language: "zip"; content: ""; byteLength: number } |
  { kind: "workspace_file"; language: "text"; content: ""; byteLength: number }
);

// Artifact bodies from the SSE stream are offered only as explicit downloads.
// Do not truncate silently or render the generated file as HTML.
export function readArtifactFrame(raw: string): Artifact | null {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value.id !== "string" || !value.id.trim() || value.id.length > 256 ||
        typeof value.title !== "string" || !value.title.trim() || value.title.length > 512 ||
        typeof value.language !== "string" || value.language.length > 64 ||
        typeof value.content !== "string" || value.content.length > 512_000) return null;
    return { id: value.id, title: value.title, language: value.language, content: value.content };
  } catch { return null; }
}
