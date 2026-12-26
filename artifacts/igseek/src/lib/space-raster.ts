import { inflateSync } from "node:zlib";
import { SPACE_IMAGE_BYTES_MAX, SPACE_IMAGE_DATA_URL_MAX, SPACE_MAX_IMAGE_DIMENSION } from "./space-contract";

// A container/size check, not an image content classifier. Drop ancillary
// metadata (EXIF/GPS, XMP, text/comments) before a moderator can approve it.
function validDimensions(w: number, h: number): boolean {
  return Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= SPACE_MAX_IMAGE_DIMENSION && h <= SPACE_MAX_IMAGE_DIMENSION;
}
const bad = (): never => { throw new Error("Invalid raster"); };
const pngSignature = Buffer.from([137,80,78,71,13,10,26,10]);
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let b = 0; b < 8; b++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function pngCrc(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function sanitizePng(bytes: Buffer): Buffer {
  if (!bytes.subarray(0,8).equals(pngSignature)) return bad();
  const keep: Buffer[] = [pngSignature], image: Buffer[] = [];
  let p = 8, count = 0, w = 0, h = 0, rowBytes = 0, type = 0, seenPalette = false, inData = false, endedData = false;
  const seen = new Set<string>();
  const preserved = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "sRGB", "gAMA", "cHRM"]);
  while (p + 12 <= bytes.length && ++count <= 512) {
    const len = bytes.readUInt32BE(p), end = p + len + 12;
    if (len > SPACE_IMAGE_BYTES_MAX || end > bytes.length) return bad();
    const name = bytes.toString("ascii",p+4,p+8), data = bytes.subarray(p+8,p+8+len);
    if (!/^[A-Za-z]{4}$/.test(name) || pngCrc(bytes.subarray(p+4,p+8+len)) !== bytes.readUInt32BE(p+8+len)) return bad();
    if (count === 1 && name !== "IHDR") return bad();
    if (name !== "IDAT" && inData) endedData = true;
    if (["acTL","fcTL","fdAT"].includes(name)) return bad(); // no animated PNG
    if (name === "IHDR") {
      if (count !== 1 || len !== 13) return bad();
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      type = data[9]; const depth = data[8], channels = ({0:1,2:3,3:1,4:2,6:4} as Record<number,number>)[type];
      const validDepths = type === 0 || type === 3 ? [1,2,4,8] : [8];
      // Generated images use ordinary 8-bit, non-interlaced encodings. Fail
      // closed for more complex formats rather than inflate unknown scanlines.
      if (!validDimensions(w,h) || !channels || !validDepths.includes(depth) || data[10] || data[11] || data[12]) return bad();
      rowBytes = Math.ceil(w * channels * depth / 8) + 1;
    } else if (name === "PLTE") {
      if (seenPalette || inData || len === 0 || len % 3 || len > 768 || type === 0 || type === 4) return bad();
      seenPalette = true;
    } else if (name === "IDAT") {
      if (endedData || (type === 3 && !seenPalette)) return bad();
      inData = true; image.push(data);
    } else if (name === "IEND") {
      if (len || end !== bytes.length || !inData) return bad();
      const inflated = inflateSync(Buffer.concat(image), { maxOutputLength: rowBytes * h });
      if (inflated.length !== rowBytes * h) return bad();
      for (let i=0; i<h; i++) if (inflated[i * rowBytes] > 4) return bad();
      keep.push(bytes.subarray(p,end));
      return Buffer.concat(keep);
    } else if (preserved.has(name)) {
      if (inData || seen.has(name)) return bad();
      if (name === "sRGB" && len !== 1 || name === "gAMA" && len !== 4 || name === "cHRM" && len !== 32) return bad();
      if (name === "tRNS" && ((type === 0 && len !== 2) || (type === 2 && len !== 6) || (type === 3 && (!seenPalette || len === 0 || len > 256)) || type === 4 || type === 6)) return bad();
    } else if (/^[A-Z]/.test(name)) return bad(); // unknown critical chunk
    if (preserved.has(name)) keep.push(bytes.subarray(p,end));
    seen.add(name); p = end;
  }
  return bad();
}

function sanitizeJpeg(bytes: Buffer): Buffer {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bad();
  const keep = [bytes.subarray(0,2)];
  let p = 2, count = 0, frame = false, scan = false;
  while (p < bytes.length && ++count <= 1024) {
    const begin = p;
    if (bytes[p] !== 0xff) return bad();
    while (bytes[p] === 0xff) p++;
    const marker = bytes[p++];
    if (marker === 0xd9) {
      if (!frame || !scan || p !== bytes.length) return bad();
      keep.push(bytes.subarray(begin,p)); return Buffer.concat(keep);
    }
    if (p + 2 > bytes.length || marker === undefined || marker === 0 || marker === 0xd8 || marker === 1 || marker >= 0xd0 && marker <= 0xd7) return bad();
    const len = bytes.readUInt16BE(p), end = p + len;
    if (len < 2 || end > bytes.length) return bad();
    const data = bytes.subarray(p+2,end);
    // APP0..15 and COM are optional metadata. JFIF/EXIF thumbnails and GPS
    // must not follow the public copy. Allow only standard grayscale/RGB.
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) { p = end; continue; }
    if ([0xc0,0xc1,0xc2].includes(marker)) {
      if (frame || data.length < 9 || data[0] !== 8 || !validDimensions(data.readUInt16BE(3),data.readUInt16BE(1)) || ![1,3].includes(data[5]) || data.length !== 6 + data[5]*3) return bad();
      frame = true;
    } else if (marker === 0xda) {
      if (!frame || data.length < 6 || ![1,2,3].includes(data[0]) || data.length !== 4 + data[0]*2) return bad();
      scan = true;
      p = end;
      let entropy = false;
      while (p < bytes.length) {
        if (bytes[p] !== 0xff) { p++; entropy = true; continue; }
        const candidate = p;
        while (bytes[p] === 0xff) p++;
        if (p >= bytes.length) return bad();
        const tag = bytes[p];
        if (tag === 0 || tag >= 0xd0 && tag <= 0xd7) { p++; entropy = true; continue; }
        p = candidate; break;
      }
      if (!entropy) return bad();
      keep.push(bytes.subarray(begin,p)); continue;
    } else if (![0xdb,0xc4,0xdd].includes(marker)) return bad(); // other JPEG coding modes not supported
    keep.push(bytes.subarray(begin,end)); p = end;
  }
  return bad();
}
function sanitizeWebp(bytes: Buffer): Buffer {
  if (bytes.length < 20 || bytes.toString("ascii",0,4) !== "RIFF" || bytes.toString("ascii",8,12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length-8) return bad();
  const keep: Buffer[] = []; let p = 12, count = 0, w = 0, h = 0, canvasW = 0, canvasH = 0, foundAlpha = false, hasExtended = false;
  while (p + 8 <= bytes.length && ++count <= 128) {
    const name = bytes.toString("ascii",p,p+4), len = bytes.readUInt32LE(p+4), end = p+8+len+(len%2);
    if (len > SPACE_IMAGE_BYTES_MAX || end > bytes.length || (len%2 && bytes[end-1] !== 0)) return bad();
    const data = bytes.subarray(p+8,p+8+len);
    if (["ANIM","ANMF"].includes(name)) return bad();
    if (name === "VP8X") {
      if (count !== 1 || len !== 10 || data[0] & 0xc3 || data[1] || data[2] || data[3]) return bad();
      canvasW = data.readUIntLE(4,3)+1; canvasH = data.readUIntLE(7,3)+1;
      if (!validDimensions(canvasW,canvasH)) return bad();
      const copy=Buffer.from(bytes.subarray(p,end)); copy[8] &= 0x10; // only alpha flag, no metadata
      keep.push(copy); hasExtended = true;
    } else if (name === "ALPH") {
      if (!hasExtended || foundAlpha || w || !len) return bad();
      foundAlpha = true; keep.push(bytes.subarray(p,end));
    } else if (name === "VP8 ") {
      if (w || data.length < 10 || data[0]&1 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) return bad();
      w = data.readUInt16LE(6)&0x3fff; h = data.readUInt16LE(8)&0x3fff;
      if (!validDimensions(w,h)) return bad(); keep.push(bytes.subarray(p,end));
    } else if (name === "VP8L") {
      if (foundAlpha || w || data.length < 5 || data[0] !== 0x2f) return bad();
      const bits=data.readUInt32LE(1); if (bits>>>29) return bad();
      w=(bits&0x3fff)+1; h=((bits>>>14)&0x3fff)+1;
      if (!validDimensions(w,h)) return bad(); keep.push(bytes.subarray(p,end));
    }
    // Other chunks are metadata or unrecognized extras, not part of the image.
    p = end;
  }
  if (!w || p !== bytes.length || (hasExtended && (w !== canvasW || h !== canvasH))) return bad();
  const header = Buffer.alloc(12); header.write("RIFF",0); header.writeUInt32LE(4+keep.reduce((n,x)=>n+x.length,0),4); header.write("WEBP",8);
  return Buffer.concat([header,...keep]);
}

/** Returns canonical, metadata-stripped base64; no network or disk access. */
export function sanitizeSpaceRaster(value: string): string | null {
  if (typeof value !== "string" || value.length > SPACE_IMAGE_DATA_URL_MAX) return null;
  const m = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) return null;
  try {
    const bytes=Buffer.from(m[2],"base64");
    if (!bytes.length || bytes.length > SPACE_IMAGE_BYTES_MAX || bytes.toString("base64") !== m[2]) return null;
    const result = m[1] === "png" ? sanitizePng(bytes) : m[1] === "jpeg" ? sanitizeJpeg(bytes) : sanitizeWebp(bytes);
    return `data:image/${m[1]};base64,${result.toString("base64")}`;
  } catch { return null; }
}
