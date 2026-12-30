// Optional one-release read-only production check. Not imported by the app
// or invoked by normal builds. Never logs configuration, IDs, names or URLs.
import { checkTelegramConnection, telegramConfig } from "./src/lib/creator-telegram-core";

async function run(){
  const env=process.env;
  if(env.VERCEL_ENV!=="production"||env.VERCEL_GIT_COMMIT_REF!=="main"||
    env.VERCEL_GIT_REPO_OWNER!=="ansofttop-bot"||env.VERCEL_GIT_REPO_SLUG!=="igseek-ai-copilot-replit-2026"){
    console.log("telegram_probe: skipped_outside_production_scope");return;
  }
  const channel=telegramConfig("post"),idea=telegramConfig("idea");
  // Compare against the previously verified official channel, never use this
  // constant to route traffic, choose alternative destinations or send.
  const channelResult=channel&&channel.destinationId==="-1004077721895"
    ?checkTelegramConnection(channel)
    :Promise.resolve({ok:false as const,reason:channel?"channel_identity_mismatch":"telegram_not_configured"});
  const ideaResult=idea?checkTelegramConnection(idea):Promise.resolve({ok:false as const,reason:"telegram_not_configured"});
  const [post,privateIdea]=await Promise.all([channelResult,ideaResult]);
  console.log("telegram_probe: post="+(post.ok?post.verification:post.reason)+" idea="+(privateIdea.ok?privateIdea.verification:privateIdea.reason));
  if(!post.ok||!privateIdea.ok)process.exitCode=1;
}
void run().catch(()=>{console.error("telegram_probe: check_unavailable");process.exitCode=1;});
