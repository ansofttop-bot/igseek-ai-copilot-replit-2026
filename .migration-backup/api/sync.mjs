import { handleSyncRequest } from "./_handlers.mjs";

async function run(request) {
  try {
    return await handleSyncRequest(request);
  } catch (err) {
    console.error("Vercel /api/sync error:", err);
    return Response.json(
      { error: err?.message || "Internal server error" },
      { status: 500 },
    );
  }
}

export const GET = run;
export const POST = run;
export const PUT = run;
export const PATCH = run;
export const DELETE = run;
export const OPTIONS = run;
