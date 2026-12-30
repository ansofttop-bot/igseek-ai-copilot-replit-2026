import {activateCoownerGift} from "./src/lib/subscription-server";
if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_GIT_COMMIT_REF === "main" &&
    process.env.VERCEL_GIT_REPO_SLUG === "igseek-ai-copilot-replit-2026" &&
    process.env.SUPABASE_URL?.replace(/\/+$/, "") === "https://zmrcqdnkebfimcpirnac.supabase.co" && Date.now()<Date.parse("2026-12-31T00:00:00Z")) {
  activateCoownerGift().catch(e=>{
    const stage = ["configuration","recipient","role","prior subscription","claim","readback"].includes(e?.message) ? e.message : "storage";
    console.error("Gift activation failed at "+stage);
    process.exitCode=1;
  });
} else console.log("Gift release skipped outside approved production scope");
