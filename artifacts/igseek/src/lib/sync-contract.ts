import { z } from "zod";
const collections=["profiles","chats","chat_messages","projects","memories","library_files","engine_projects"] as const;
const id=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).refine(v=>!["__proto__","constructor","prototype"].includes(v));
const collection=z.enum(collections);
const data=z.record(z.string(),z.unknown());
const item=z.object({collection:collection.optional(),id:id.optional(),docId:id.optional(),data:data.optional()}).passthrough();
export const SyncMutationSchema=z.object({action:z.enum(["upsert","batch_upsert","delete"]).default("upsert"),collection:collection.optional(),docId:id.optional(),chatId:id.optional(),field:z.string().regex(/^[A-Za-z0-9_]{1,64}$/).optional(),value:z.union([z.string().max(512),z.number().finite(),z.boolean(),z.null()]).optional(),data:data.optional(),docs:z.array(item).min(1).max(200).optional()}).superRefine((body,ctx)=>{
  const fail=(message:string)=>ctx.addIssue({code:"custom",message});
  if(body.action==="batch_upsert"){
    if(!body.docs?.length||body.docs.some(d=>!(d.collection||body.collection)||!(d.docId||d.id||id.safeParse(d.data?.id).success)))fail("Every batch item needs collection and stable ID");
  }else if(!body.collection)fail("Missing collection");
  if(body.action==="upsert"&&(!body.data||!(body.docId||id.safeParse(body.data.id).success)))fail("Missing document data or stable ID");
  if(body.action==="delete"&&Number(Boolean(body.docId))+Number(Boolean(body.chatId))+Number(Boolean(body.field&&body.value!==undefined))!==1)fail("Exactly one delete selector required");
});
