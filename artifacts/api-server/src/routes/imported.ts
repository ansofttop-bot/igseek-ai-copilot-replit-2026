import { Router, type IRouter, type Request as ExpressRequest, type Response as ExpressResponse, type NextFunction } from "express";
// @ts-ignore The imported Vercel bundle is JavaScript without a declaration file.
import * as handlers from "../imported/_handlers.mjs";
import { logger } from "../lib/logger";
import { AssistantActionBody, AssistantActionResponse } from "@workspace/api-zod";

type Handler = (request: Request) => Promise<globalThis.Response>;

const router: IRouter = Router();
// Build resolves this legacy module to the live TypeScript entry. No stale generated bundle is executed.
(handlers as unknown as {startAssistantScheduler:(onError:(err:unknown)=>void)=>void}).startAssistantScheduler(() => logger.error("Assistant scheduler failed; inspect assistant delivery status"));

// Apply before the API router, including native Express routes. The runtime
// guard reads only request metadata; body parsers and handlers still own the body.
export async function ownerRuntimeGate(req:ExpressRequest,res:ExpressResponse,next:NextFunction) {
  try {
    const headers=new Headers();
    for(const [name,value] of Object.entries(req.headers))if(value)headers.set(name,Array.isArray(value)?value.join(", "):value);
    const url=new URL(`${req.protocol}://${req.get("host")||"localhost"}${req.originalUrl}`);
    const path=url.pathname.replace(/\\/+$/,"");
    const guard=(handlers as unknown as {guardOwnerRuntimeRequest:(request:Request,path?:string)=>Promise<Response|null>}).guardOwnerRuntimeRequest;
    const response=await guard(new Request(url,{method:req.method,headers}),path);
    if(!response){next();return;}
    res.status(response.status);
    response.headers.forEach((value,name)=>{
      if(name.toLowerCase()!=="transfer-encoding"&&name.toLowerCase()!=="connection")res.setHeader(name,value);
    });
    res.send(Buffer.from(await response.arrayBuffer()));
  }catch{res.status(503).json({ok:false,code:"owner_runtime_unavailable"});}
}

function bridge(handler: Handler) {
  return async (req: ExpressRequest, res: ExpressResponse) => {
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (value) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      }

      const method = req.method.toUpperCase();
      const body = Buffer.isBuffer(req.body)
        ? req.body
        : req.body && typeof req.body === "object"
          ? Buffer.from(JSON.stringify(req.body))
          : undefined;
      const ac = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) ac.abort();
      });
      const request = new Request(
        `${req.protocol}://${req.get("host") || "localhost"}${req.originalUrl}`,
        {
          method,
          headers,
          signal: ac.signal,
          body: method === "GET" || method === "HEAD" || !body?.length
            ? undefined
            : new Uint8Array(body),
        },
      );

      const response = await handler(request);
      res.status(response.status);
      response.headers.forEach((value, name) => {
        if (name.toLowerCase() !== "transfer-encoding" && name.toLowerCase() !== "connection") {
          res.setHeader(name, value);
        }
      });

      if (response.headers.get("content-type")?.includes("text/event-stream")) {
        res.setHeader("cache-control", "no-cache, no-transform");
        res.setHeader("x-accel-buffering", "no");
        res.socket?.setNoDelay?.(true);
        res.flushHeaders();
        if (!response.body) {
          res.end();
          return;
        }

        const reader = response.body.getReader();
        let clientClosed = false;
        const onClose = () => {
          clientClosed = true;
          void reader.cancel().catch(() => undefined);
        };
        res.on("close", onClose);
        try {
          while (!clientClosed) {
            const { done, value } = await reader.read();
            if (done || clientClosed) break;
            if (!res.writableEnded) res.write(Buffer.from(value));
          }
        } finally {
          res.off("close", onClose);
          if (!res.writableEnded) res.end();
        }
        return;
      }

      res.send(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      req.log.error({ err }, "Imported API handler failed");
      if (!res.headersSent) {
        res.status(500).json({ error: "Internal server error" });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  };
}

router.all("/playbook-step", bridge((handlers as unknown as {handlePlaybookStepPost: Handler}).handlePlaybookStepPost));
router.all("/air-revision", bridge((handlers as unknown as {handleAirRevisionPost: Handler}).handleAirRevisionPost));
router.all("/assistant-reference", bridge((handlers as unknown as {handleAssistantReferencePost: Handler}).handleAssistantReferencePost));
router.all("/browser-control", bridge((handlers as unknown as { handleAssistantBrowserControl: Handler }).handleAssistantBrowserControl));
router.all("/owner", bridge((handlers as unknown as { handleOwnerRequest: Handler }).handleOwnerRequest));
router.all("/creator/telegram", bridge((handlers as unknown as { handleCreatorTelegram: Handler }).handleCreatorTelegram));
router.all("/creator/profile", bridge((handlers as unknown as { handleCreatorProfile: Handler }).handleCreatorProfile));
router.all("/creator/public", bridge((handlers as unknown as { handlePublicCreator: Handler }).handlePublicCreator));
router.all("/creator/me", bridge((handlers as unknown as { handleCreatorMe: Handler }).handleCreatorMe));
router.all("/creator/consent", bridge((handlers as unknown as { handleCreatorConsent: Handler }).handleCreatorConsent));
router.all("/device-connector", bridge((handlers as unknown as { handleDeviceConnectorRequest: Handler }).handleDeviceConnectorRequest));
router.all("/space", bridge((handlers as unknown as { handleSpaceRequest: Handler }).handleSpaceRequest));
router.all("/polls", bridge((handlers as unknown as {handlePollParticipantRequest:Handler}).handlePollParticipantRequest));
router.all("/creator/polls", bridge((handlers as unknown as {handleCreatorPollRequest:Handler}).handleCreatorPollRequest));
router.all("/creator/stats", bridge((handlers as unknown as {handleCreatorStatsRequest:Handler}).handleCreatorStatsRequest));
router.all("/background-chat", bridge(request => (handlers as unknown as {handleBackgroundChat:(req:Request,handler:Handler,schedule:(p:Promise<void>)=>void)=>Promise<Response>}).handleBackgroundChat(request, ((handlers as any).handleChatWithVideoOrTextPost || handlers.handleChatPost) as Handler, p => { void p.catch(()=>{}); })));
router.all("/creator/chats", bridge((handlers as unknown as { handleCreatorChatsRequest: Handler }).handleCreatorChatsRequest));
router.all("/chat", bridge(((handlers as any).handleChatWithVideoOrTextPost || handlers.handleChatPost) as Handler));
router.all("/assistant", bridge(async (request) => {
  if (request.method !== "POST") return new Response(JSON.stringify({error:"Method not allowed"}),{status:405,headers:{"content-type":"application/json"}});
  const body = await request.clone().json().catch(() => null);
  if (!AssistantActionBody.safeParse(body).success) return new Response(JSON.stringify({error:"Некорректный запрос помощника."}),{status:400,headers:{"content-type":"application/json"}});
  const response = await (handlers as unknown as {handleAssistantRequest:Handler}).handleAssistantRequest(request);
  if (response.ok) AssistantActionResponse.parse(await response.clone().json());
  return response;
}));
router.get("/assistant/oauth/callback", bridge((handlers as unknown as {handleAssistantRequest:Handler}).handleAssistantRequest));
router.get("/photo-search", bridge((handlers as unknown as { handlePhotoSearch: Handler }).handlePhotoSearch));
router.get("/skills", bridge((handlers as unknown as { handleSkillsRequest: Handler }).handleSkillsRequest));
router.all("/flow", bridge(handlers.handleFlowRequest as Handler));
router.all("/memory", bridge(handlers.handleMemoryRequest as Handler));
router.all("/library", bridge(handlers.handleLibraryRequest as Handler));
router.all("/subscription", bridge(handlers.handleSubscriptionRequest as Handler));
router.all("/sync", bridge(handlers.handleSyncRequest as Handler));
router.all("/legal", bridge(handlers.handleLegalRequest as Handler));
router.all("/transcribe", bridge(handlers.handleTranscribePost as Handler));
router.use("/auth/github", bridge(handlers.handleGitHubAuth as Handler));
router.post("/wave/tts", bridge((handlers as any).handleWaveTtsPost as Handler));
router.use("/video", bridge((handlers as any).handleVideoRequest as Handler));
router.use("/local-models", bridge((handlers as any).handleLocalModelsRequest as Handler));

router.post("/create-donation", (_req, res) => {
  res.status(404).json({ error: "Donations are disabled. IGseek is 100% free." });
});

router.get("/health", (_req, res) => {
  res.status(200).json({ ok: true, uptime: Math.round(process.uptime()) });
});

export default router;
