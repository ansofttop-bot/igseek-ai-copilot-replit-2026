import {sanitizeSpaceRaster} from "./space-raster";
import {CreatorAccessError, requireCreatorCapability, visibleCreatorMedal} from "./creator-access";
import {getCreatorPool} from "./creator-storage";
import {normalizeCreatorAppearance} from "./creator-personalization";
import {initialProfile,readCreatorProfile} from "./creator-profile";
import {readJson} from "./isolated-text-http";

const headers = {"Cache-Control":"private, no-store","Vary":"Authorization","X-Content-Type-Options":"nosniff"};
const json = (data: unknown, status=200) => Response.json(data,{headers,status});

// This singleton is provisioned by the DB owner. Users cannot claim the
// slot, change its UID, or attach a medal to another Space author.
export async function creatorOnPage(owners:string[]) {
  if(!owners.length)return null;
  const {rows}=await getCreatorPool().query(
    "SELECT owner_id FROM igseek_creator.profiles WHERE owner_id=ANY($1::text[]) LIMIT 2",[owners]
  );
  if(rows.length!==1 || !await visibleCreatorMedal(rows[0].owner_id))return null;
  return String(rows[0].owner_id);
}

async function currentCreator() {
  const {rows} = await getCreatorPool().query(
    "SELECT owner_id, public_profile FROM igseek_creator.profiles LIMIT 2"
  );
  if (rows.length!==1 || !await visibleCreatorMedal(rows[0].owner_id)) return null;
  const profile=readCreatorProfile(rows[0].public_profile ?? initialProfile);
  return profile ? {uid:String(rows[0].owner_id),profile} : null;
}

export async function handlePublicCreator(request: Request) {
  if(request.method!=="GET")return json({ok:false},405);
  try {
    const current=await currentCreator();
    return json({ok:true,profile:current?.profile??null});
  } catch {return json({ok:false},503);}
}

export async function handleCreatorProfile(request: Request) {
  if(!["GET","POST"].includes(request.method))return json({ok:false},405);
  try {
    const {user,access}=await requireCreatorCapability(request,"creator:customization");
    if(!access.capabilities.includes("creator:dashboard"))return json({ok:false},403);
    const pool=getCreatorPool();
    if(request.method==="GET"){
      const row=(await pool.query(
        "SELECT public_profile,appearance FROM igseek_creator.profiles WHERE owner_id=$1",[user.id]
      )).rows[0];
      if(!row)return json({ok:false},403);
      return json({ok:true,profile:readCreatorProfile(row.public_profile)??initialProfile,
        appearance:row.appearance?normalizeCreatorAppearance(row.appearance):null});
    }
    const data=await readJson(request,1_100_000,request.signal).catch(()=>null);
    if(!data || typeof data!=="object" || Array.isArray(data) || Object.keys(data).length!==1)
      return json({ok:false},400);
    let result;
    if("profile" in data){
      const profile=readCreatorProfile(data.profile);
      if(!profile)return json({ok:false},400);
      for(const field of ["emoji","status","avatar"] as const){
        const image=profile[field];
        if(image){
          const safe=sanitizeSpaceRaster(image);
          if(!safe)return json({ok:false},400);
          profile[field]=safe;
        }
      }
      result=await pool.query(
        "UPDATE igseek_creator.profiles SET public_profile=$1::jsonb, updated_at=now() WHERE owner_id=$2",
        [JSON.stringify(profile),user.id]);
    }else if("appearance" in data && data.appearance && typeof data.appearance==="object" && !Array.isArray(data.appearance)){
      const appearance=normalizeCreatorAppearance(data.appearance);
      result=await pool.query(
        "UPDATE igseek_creator.profiles SET appearance=$1::jsonb, updated_at=now() WHERE owner_id=$2",
        [JSON.stringify(appearance),user.id]);
    }else return json({ok:false},400);
    return result.rowCount===1?json({ok:true}):json({ok:false},403);
  }catch(e){return json({ok:false},e instanceof CreatorAccessError?e.status:503);}
}
