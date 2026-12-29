# Creator cabinet — Telegram drafts
The server publishes only an immutable Idea/Post draft saved through the explicit creator review action. It checks the verified account's `creator:posts` capability at both preview and publish (plus `creator:ideas` for Idea drafts); the draft ID is resolved within that account's workspace. The UI shows the exact draft as plain text and the configured destination label, then requires a separate confirmation action. A signed five-minute confirmation binds account, kind, draft ID/version, the text and fixed destination. Neither the client nor a model supplies credentials, recipient, or arbitrary post text.

Server-only deployment configuration (no sample or production credentials are included):
- `IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN`: a dedicated Bot API token, restricted to the owner's intended publication channel/group.
- `IGSEEK_CREATOR_TELEGRAM_CHAT_ID`: exact numeric `-100…` official channel ID for Post drafts. Names/URLs are not accepted.
- `IGSEEK_CREATOR_TELEGRAM_LABEL`: fixed official-channel label shown for Post drafts.
- `IGSEEK_CREATOR_IDEA_CHAT_ID`: exact positive numeric private recipient ID exclusively for Idea drafts; the dedicated bot must be permitted to message this person.
- `IGSEEK_CREATOR_IDEA_LABEL`: fixed private recipient label shown for Ideas. Missing or invalid settings for one destination fail closed; they never fall back to the other.
- `IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET`: independent high-entropy secret, at least 32 characters.
- An explicitly selected creator-only PostgreSQL backend for the durable one-send ledger. Use the same `IGSEEK_CREATOR_STORAGE=space` (when deliberately choosing the Space pool) or `main` (default) as the other creator features. The ledger lives exclusively in its own private schema `igseek_creator_telegram_v1`; it never queries Space social data or fails over silently. The deployment DB role must be able to create and secure that schema, or publication remains disabled.

Missing configuration/storage disables publishing. The bot must have permission to publish to the configured destination; configuration alone does not establish that it has permission. GET availability and preview never contact Telegram.

A confirmed Bot API success with matching numeric chat, expected private/channel type and exact text creates a destination-bound receipt; a definite Bot API rejection can only be retried following fresh preview/confirmation; ambiguous network/provider/storage failures permanently block retry for that draft. Check the actual channel before creating any replacement. No attachments, HTML parsing, arbitrary destinations, bulk broadcasts, or auto-posting. No runtime performs paid broadcasts. See the [Bot API sendMessage contract](https://core.telegram.org/bots/api#sendmessage).
