// Validation shared by the UI and server; no filesystem access.
const types: Record<string,string> = {
  txt:"text/plain", md:"text/markdown", csv:"text/csv", tsv:"text/tab-separated-values",
  pdf:"application/pdf", png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp",
};
export function uploadSource(raw:unknown) {
  if(typeof raw!=="string"||raw.length>240)return;
  // Only top-level documents and named exchange directories. Never hidden trees,
  // profiles, credentials, scripts, executable files, URLs, or host paths.
  const rel=raw.replace(/^\/workspace\//,"");
  const m=/^(?:(?:downloads|exports|documents)\/)?([\p{L}\p{N}][\p{L}\p{N} _.-]{0,100}\.([A-Za-z]+))$/u.exec(rel);
  if(!m || rel.includes("..") || /[\r\n]/.test(rel))return;
  const mime=Object.hasOwn(types,m[2].toLowerCase())?types[m[2].toLowerCase()]:undefined;
  return mime ? {rel,name:m[1],mime} : undefined;
}
export function secureOrigin(value:unknown){
  if(typeof value!=="string"||value.length>255)return;
  try {const u=new URL(value); if(u.protocol==="https:"&&u.origin===value)return value;}catch{}
  return undefined;
}
