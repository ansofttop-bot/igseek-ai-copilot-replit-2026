// Run from a trusted terminal. Set credentials in private environment variables.
const token = process.env.IGSEEK_TELEGRAM_BOT_TOKEN || "";
const secret = process.env.IGSEEK_TELEGRAM_WEBHOOK_SECRET || "";
const address = process.env.IGSEEK_TELEGRAM_WEBHOOK_URL || "";
const rawUrl = URL.canParse(address) ? new URL(address) : null;
const identify = process.argv[2] === "--identify";
if (!/^\d{6,}:[\w-]{25,}$/.test(token) || (!identify && (!/^[\w-]{32,256}$/.test(secret) ||
    !rawUrl || rawUrl.protocol !== "https:" || rawUrl.pathname !== "/api/telegram/igseek" ||
    rawUrl.username || rawUrl.password || rawUrl.search || rawUrl.hash))) {
  console.error("Set the bot token, webhook secret and public HTTPS /api/telegram/igseek URL in your private environment.");
  process.exit(1);
}
async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("Telegram rejected the request.");
  const data = await res.json();
  if (data?.ok !== true) throw Error("Telegram rejected the request.");
  return data.result;
}
try {
  const bot = await call("getMe", {});
  if (!bot?.can_connect_to_business) throw Error("Secretary Mode is not enabled for this bot.");
  const current = await call("getWebhookInfo", {});
  if (identify) {
    if (current.url) throw Error("This bot already has a webhook. Identification requires a new bot without a webhook.");
    const updates = await call("getUpdates", { timeout: 0, limit: 100, allowed_updates: ["business_message"] });
    const m = updates.findLast(u => u.business_message?.text?.trim() === "/igseek" &&
      u.business_message.chat?.type === "private" && u.business_message.from?.id === u.business_message.chat.id &&
      !u.business_message.from?.is_bot && !u.business_message.sender_business_bot)?.business_message;
    if (!m) throw Error("Telegram has no test /igseek message yet.");
    const link = await call("getBusinessConnection", { business_connection_id: m.business_connection_id });
    if (!link?.is_enabled || !link?.rights?.can_reply || ![link.user?.id, m.chat?.id].every(Number.isSafeInteger) || link.user.id === m.chat.id) {
      throw Error("Telegram test chat is not eligible for replies.");
    }
    console.log("IGSEEK_TELEGRAM_OWNER_ID=" + link.user.id);
    console.log("IGSEEK_TELEGRAM_TEST_CHAT_ID=" + m.chat.id);
  } else {
    if (current.url && current.url !== rawUrl.href) throw Error("This bot already has a different webhook. Refusing to replace it.");
    await call("setWebhook", { url: rawUrl.href, secret_token: secret, allowed_updates: ["business_message"], max_connections: 1 });
    const next = await call("getWebhookInfo", {});
    if (next.url !== rawUrl.href || !next.allowed_updates?.includes("business_message")) throw Error("Webhook verification failed.");
    console.log("Telegram confirms the IGseek webhook. This does not verify end-to-end replies.");
  }
} catch (error) {
  // Avoid logging fetch errors or Telegram response objects that could contain credentials.
  console.error(error instanceof Error && (error.message.startsWith("Telegram ") || error.message.startsWith("This bot ") || error.message.startsWith("Secretary Mode") || error.message.startsWith("Webhook ")) ? error.message : "Webhook registration failed.");
  process.exitCode = 1;
}
