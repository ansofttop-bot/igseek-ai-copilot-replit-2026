# IGseek: Telegram Chat Automation pilot

One owner and one explicitly configured private test chat. This does not support groups, imports, reading old chats, attachments, sending on a timer, or model tools. Do not start with the owner's normal conversations.

## Before activation

1. Create a **new** bot via [BotFather](https://t.me/BotFather), enable Secretary Mode and keep its bot token private. This bot should not already have a webhook.
2. On the account to automate, open Telegram → Settings → Chat Automation. Select the bot, **Only Selected Chats**, pick one consenting test participant, and grant **Reply to Messages** only. The participant should know that this is a bot pilot and explicit questions go to IGseek's AIKeys model. Make no changes to other chats, read receipts, deletion, or profile permissions.
3. The participant sends `/igseek` in that private conversation. Run `node scripts/telegram/register-igseek-webhook.mjs --identify` in a trusted terminal with `IGSEEK_TELEGRAM_BOT_TOKEN` set privately. It displays the owner and participant IDs without printing messages, and refuses to replace or turn off an existing webhook. Confirm the intended participant before using the IDs.

## Configure server secrets

| Name | Value |
|---|---|
| `IGSEEK_TELEGRAM_ENABLED` | `true` only after agreeing to run this pilot; absent/false returns 404 |
| `IGSEEK_TELEGRAM_CONSENT_PROVIDER` | `aikeys` only if the owner approves sending the explicitly opted-in question to AIKeys |
| `IGSEEK_TELEGRAM_BOT_TOKEN` | BotFather token; server secret only |
| `IGSEEK_TELEGRAM_WEBHOOK_SECRET` | A fresh random secret, 32–256 characters (ASCII letters, digits, underscore, hyphen) |
| `IGSEEK_TELEGRAM_OWNER_ID` | Owner ID from identification |
| `IGSEEK_TELEGRAM_TEST_CHAT_ID` | One private peer ID from identification |

The server also needs its existing PostgreSQL credentials and the IGseek AIKeys key. This pilot accepts only HTTPS at `api.aikeysforyou.com`; it will not silently send messages to a custom provider. The database role needs permission to create the small `igseek_telegram_pilot_receipts` table. Do not weaken existing access or store tokens in code, URLs shared with others, client-side env vars, chat, or logs.

Deploy, then run `node scripts/telegram/register-igseek-webhook.mjs` with the bot token and the same webhook secret in the terminal environment, plus `IGSEEK_TELEGRAM_WEBHOOK_URL` equal to your public HTTPS deployment URL ending in `/api/telegram/igseek`. The script only registers business-message updates and refuses a different existing URL.

## Smoke test and stop

- From the selected chat, send a fresh `/igseek`: the reply identifies itself as an automated reply and discloses AIKeys. No AI call is made yet.
- Send `/igseek согласен: Как скачать отчёт?`: expect one plain-text auto-reply. A normal message, an edit, outgoing message or another chat should not produce an answer.
- The model receives just the question after the prefix. No transcript is stored by this webhook. It keeps numeric receipt identifiers for deduplication (pruning entries older than two days when a new accepted message arrives) and caps handled test messages at 20 per rolling day. A heuristic blocks some obvious sensitive inputs; it is not a comprehensive privacy filter. Do not test with real personal data or secrets.
- To stop, disconnect the bot in Telegram and disable `IGSEEK_TELEGRAM_ENABLED`. If retiring the pilot, remove its receipt rows and server secrets. The webhook does not retry an uncertain send.
- References: [Telegram Bot API](https://core.telegram.org/bots/api) and [Telegram Bot Developer Terms](https://telegram.org/tos/bot-developers#5-4-telegram-business).
