import sharp from "sharp";

// JSON overhead and Firestore's 1 MiB document cap are deliberately respected.
// A private SQL row may use the larger budget under its 2 MB CHECK constraint.
export const LEGACY_BACKGROUND_ROW_BYTES = 750_000;
export const PRIVATE_BACKGROUND_ROW_BYTES = 1_800_000;
export const LEGACY_BACKGROUND_IMAGE_BYTES = 500_000;
export const PRIVATE_BACKGROUND_IMAGE_BYTES = 1_700_000;
export const BACKGROUND_IMAGE_RESERVE_BYTES = 24_000;
const DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_INPUT_BYTES = 7_000_000;
export type BackgroundGeneratedImage = Record<string, unknown> & {dataUrl: string};
const bytes = (value:unknown)=>Buffer.byteLength(JSON.stringify(value));

export function readBackgroundGeneratedImage(value:unknown):BackgroundGeneratedImage|null{
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const image=value as Record<string,unknown>;
  const dataUrl=image.dataUrl;
  if(typeof dataUrl!=="string"||dataUrl.length>MAX_INPUT_BYTES||!DATA_URL.test(dataUrl))return null;
  const safe:BackgroundGeneratedImage={dataUrl};
  // Keep the existing GeneratedImage card shape. Avoid copying arbitrary huge fields.
  for(const field of ["id","title","prompt","description"]){
    if(typeof image[field]==="string")safe[field]=(image[field] as string).slice(0,8000);
  }
  return safe;
}

/** Preserve original bytes whenever the store can actually fit them. Otherwise
 * encode a high-quality WebP at its original resolution first. Only reduce the
 * dimensions if quality adjustments cannot meet the storage budget. */
export async function fitBackgroundGeneratedImage(image:BackgroundGeneratedImage,budget:number):Promise<BackgroundGeneratedImage|null>{
  if(budget<12_000)return null;
  if(bytes(image)<=budget)return image;
  try{
    const match=DATA_URL.exec(image.dataUrl);
    if(!match)return null;
    const source=sharp(Buffer.from(match[2],"base64"),{failOn:"error",limitInputPixels:24_000_000,animated:true});
    const info=await source.metadata();
    const maxDim=Math.max(info.width||0,info.pageHeight||info.height||0);
    if(!maxDim)return null;
    // Keep FLUX's 1024 px dimensions unless the payload is unusually large.
    for(const [max,quality] of [[maxDim,92],[maxDim,85],[maxDim,76],[Math.min(maxDim,900),80],[Math.min(maxDim,768),75],[Math.min(maxDim,640),68],[Math.min(maxDim,480),60]]){
      const encoded=await source.clone().resize({width:max,height:max,fit:"inside",withoutEnlargement:true})
        .webp({quality,effort:4,alphaQuality:90}).toBuffer();
      const fitted={...image,dataUrl:"data:image/webp;base64,"+encoded.toString("base64")};
      if(bytes(fitted)<=budget)return fitted;
    }
  }catch{/* never substitute invalid/truncated bytes */}
  return null;
}
