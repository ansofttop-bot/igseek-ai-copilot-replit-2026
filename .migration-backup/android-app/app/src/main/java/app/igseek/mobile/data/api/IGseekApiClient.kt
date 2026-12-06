package app.igseek.mobile.data.api

import android.util.Base64
import app.igseek.mobile.BuildConfig
import app.igseek.mobile.data.models.AgentRoleId
import app.igseek.mobile.data.models.AiModelId
import app.igseek.mobile.data.models.AuthSession
import app.igseek.mobile.data.models.CalendarEventItem
import app.igseek.mobile.data.models.ChatAttachment
import app.igseek.mobile.data.models.ChatMessageItem
import app.igseek.mobile.data.models.EngineFileItem
import app.igseek.mobile.data.models.EngineProjectItem
import app.igseek.mobile.data.models.FlowStepItem
import app.igseek.mobile.data.models.GeneratedImageItem
import app.igseek.mobile.data.models.GmailEventItem
import app.igseek.mobile.data.models.LibraryFileItem
import app.igseek.mobile.data.models.MemoryEntryItem
import app.igseek.mobile.data.models.PushNotificationEvent
import app.igseek.mobile.data.models.SubscriptionInfo
import app.igseek.mobile.data.models.TaskEventItem
import app.igseek.mobile.data.models.WebSourceItem
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

data class StreamChatResult(
    val content: String,
    val reasoning: String,
    val images: List<GeneratedImageItem>,
    val webSources: List<WebSourceItem>,
    val calendarEvents: List<CalendarEventItem> = emptyList(),
    val taskEvents: List<TaskEventItem> = emptyList(),
    val gmailEvents: List<GmailEventItem> = emptyList()
)

data class FlowPlanResult(
    val title: String,
    val steps: List<FlowStepItem>
)

data class RedeemLicenseResult(
    val subscription: SubscriptionInfo,
    val profileSynced: Boolean = true
)

data class SubscriptionFetchResult(
    val subscription: SubscriptionInfo? = null,
    val unauthorized: Boolean = false,
    val transientError: Boolean = false
)

class IGseekApiClient(
    private val client: OkHttpClient,
    private val baseUrlProvider: () -> String,
    private val subProofProvider: () -> String? = { null }
) {
    companion object {
        private val API_KEY_REGEX = Regex(
            "\\b(?:OPENROUTER|GROQ|DEEPSEEK|APIMIRA|OPENAI|ANTHROPIC|GEMINI|GOOGLE_AI|FIREBASE|SUPABASE)_API_KEY\\b",
            RegexOption.IGNORE_CASE
        )
        private val VENDOR_MODEL_REGEX = Regex(
            "\\b(?:google|deepseek|openai|anthropic|qwen|meta-llama|mistralai|x-ai|cohere|perplexity)/[a-z0-9._:-]+\\b",
            RegexOption.IGNORE_CASE
        )
        private val THIRD_PARTY_BRAND_REGEX = Regex(
            "\\b(?:OpenRouter|DeepSeek|Groq|OpenAI|ChatGPT|Pollinations(?:\\.ai)?|APIMIRA|ApiMira|Anthropic|Claude|Gemini|Google\\s+AI|Whisper|ElevenLabs|Perplexity|Replicate|Together(?:\\.ai)?|Tavily|GPT\\s*Image\\s*2|GPT-\\d+[a-z0-9-]*|Flux|DALL-?E(?:\\s*\\d)?|Midjourney|Stability\\s*AI|Mistral|Cohere|Hugging\\s*Face|Firebase(?:\\s+Console)?|Firestore|Supabase)\\b",
            RegexOption.IGNORE_CASE
        )
        private val DUP_IGSEEK_REGEX = Regex("\\bIGseek\\s+IGseek\\b", RegexOption.IGNORE_CASE)
        private val PAREN_IGSEEK_REGEX = Regex("\\(\\s*IGseek\\s*\\)", RegexOption.IGNORE_CASE)
        private val MULTI_SPACE_REGEX = Regex("\\s{2,}")

        fun sanitizeErrorBrand(raw: String?, fallback: String = "IGseek AI request failed. Please try again."): String {
            var cleaned = raw?.trim().orEmpty()
            if (cleaned.isBlank()) return fallback
            cleaned = API_KEY_REGEX.replace(cleaned, "IGseek API key")
            cleaned = VENDOR_MODEL_REGEX.replace(cleaned, "IGseek AI")
            cleaned = THIRD_PARTY_BRAND_REGEX.replace(cleaned, "IGseek")
            cleaned = DUP_IGSEEK_REGEX.replace(cleaned, "IGseek")
            cleaned = PAREN_IGSEEK_REGEX.replace(cleaned, "")
            cleaned = MULTI_SPACE_REGEX.replace(cleaned, " ").trim()
            return cleaned.ifBlank { fallback }.take(260)
        }
    }

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val nonRedirectClient: OkHttpClient by lazy {
        client.newBuilder()
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    @Volatile
    private var activeChatCall: Call? = null

    fun cancelActiveStream() {
        runCatching { activeChatCall?.cancel() }
        activeChatCall = null
    }

    private fun resolveGatewayUrl(): String {
        val configured = baseUrlProvider().trim().trimEnd('/')
        if (configured.isNotBlank()) return configured
        val defaultApi = BuildConfig.DEFAULT_API_BASE_URL.trim().trimEnd('/')
        if (defaultApi.isNotBlank()) return defaultApi
        val bridge = BuildConfig.DEFAULT_AUTH_BRIDGE_URL.trim().trimEnd('/')
        if (bridge.isNotBlank()) return bridge
        return "https://i-gdeploy-luan.vercel.app"
    }

    private fun gatewayHeaders(builder: Request.Builder, session: AuthSession?): Request.Builder {
        if (session != null && !session.isGuest && session.idToken.isNotBlank()) {
            builder.header("Authorization", "Bearer ${session.idToken}")
        }
        val proof = subProofProvider()?.trim()
        if (!proof.isNullOrBlank()) {
            builder.header("X-IGseek-Sub-Proof", proof)
        }
        return builder
    }

    // ==================== DIRECT WEB SEARCH GROUNDING ====================

    suspend fun searchWebDirect(query: String, lang: String = "en"): List<WebSourceItem> = withContext(Dispatchers.IO) {
        val clean = query.trim().take(180)
        if (clean.isBlank()) return@withContext emptyList()
        val encoded = URLEncoder.encode(clean, StandardCharsets.UTF_8.name())
        val results = mutableListOf<WebSourceItem>()

        val wikiLang = if (lang == "en" && !clean.any { it in '\u0400'..'\u04FF' }) "en" else "ru"
        runCatching {
            val wikiUrl = "https://$wikiLang.wikipedia.org/w/api.php?action=query&list=search&srsearch=$encoded&srlimit=4&utf8=&format=json"
            val req = Request.Builder()
                .url(wikiUrl)
                .header("User-Agent", "IGseekAndroid/2.0")
                .get()
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use
                val obj = JSONObject(res.body?.string().orEmpty())
                val arr = obj.optJSONObject("query")?.optJSONArray("search") ?: return@use
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val title = item.optString("title").trim()
                    val snippet = item.optString("snippet")
                        .replace(Regex("<[^>]+>"), "")
                        .replace("&quot;", "\"")
                        .replace("&amp;", "&")
                        .trim()
                    if (title.isNotBlank()) {
                        val slug = URLEncoder.encode(title.replace(' ', '_'), StandardCharsets.UTF_8.name())
                        results.add(
                            WebSourceItem(
                                title = title,
                                url = "https://$wikiLang.wikipedia.org/wiki/$slug",
                                snippet = snippet
                            )
                        )
                    }
                }
            }
        }

        runCatching {
            val ddgUrl = "https://api.duckduckgo.com/?q=$encoded&format=json&no_html=1&skip_disambig=1"
            val req = Request.Builder()
                .url(ddgUrl)
                .header("User-Agent", "IGseekAndroid/2.0")
                .get()
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use
                val obj = JSONObject(res.body?.string().orEmpty())
                val abstractText = obj.optString("AbstractText").trim()
                val abstractUrl = obj.optString("AbstractURL").trim()
                val heading = obj.optString("Heading").trim()
                if (abstractText.isNotBlank() && abstractUrl.isNotBlank()) {
                    results.add(
                        0,
                        WebSourceItem(
                            title = heading.ifBlank { "DuckDuckGo" },
                            url = abstractUrl,
                            snippet = abstractText.take(280)
                        )
                    )
                }
            }
        }

        results.distinctBy { it.url }.take(5)
    }

    // ==================== STREAMING CHAT (OPENROUTER TEXT & TIERED IMAGE GENERATION) ====================

    suspend fun streamChat(
        session: AuthSession?,
        history: List<ChatMessageItem>,
        model: AiModelId,
        agent: AgentRoleId,
        webSearch: Boolean,
        reasoning: Boolean,
        councilMode: Boolean = false,
        imageMode: Boolean,
        memories: List<MemoryEntryItem>,
        language: String,
        attachments: List<ChatAttachment>,
        idempotencyKey: String,
        imageQuotaUsed: Int = 0,
        imageQuotaResetAt: Long = 0L,
        onDelta: (String) -> Unit,
        onReasoning: (String) -> Unit,
        onImage: (GeneratedImageItem) -> Unit,
        onSources: (List<WebSourceItem>) -> Unit,
        onNotification: (PushNotificationEvent) -> Unit = {},
        onCalendarEvent: (CalendarEventItem) -> Unit = {},
        onTaskEvent: (TaskEventItem) -> Unit = {},
        onGmailEvent: (GmailEventItem) -> Unit = {},
        onMemoryUpdated: () -> Unit = {},
        onTabTransition: (targetTab: String, reason: String) -> Unit = { _, _ -> },
        onImageStart: (title: String, prompt: String) -> Unit = { _, _ -> },
        onImageError: () -> Unit = {},
        onImageLimit: () -> Unit = {}
    ): StreamChatResult = withContext(Dispatchers.IO) {
        val lastUserText = history.lastOrNull { it.role == "user" }?.content.orEmpty().trim()
        val effectiveImageMode = imageMode ||
            lastUserText.startsWith("/img ", ignoreCase = true) ||
            lastUserText.startsWith("/imagine ", ignoreCase = true)

        val gateway = resolveGatewayUrl()
        val result = streamChatViaGateway(
            gateway = gateway,
            session = session,
            history = history,
            model = model,
            agent = agent,
            webSearch = webSearch,
            reasoning = reasoning,
            councilMode = councilMode,
            imageMode = effectiveImageMode,
            memories = memories,
            attachments = attachments,
            idempotencyKey = idempotencyKey,
            imageQuotaUsed = imageQuotaUsed,
            imageQuotaResetAt = imageQuotaResetAt,
            onDelta = onDelta,
            onReasoning = onReasoning,
            onImage = onImage,
            onNotification = onNotification,
            onCalendarEvent = onCalendarEvent,
            onTaskEvent = onTaskEvent,
            onGmailEvent = onGmailEvent,
            onMemoryUpdated = onMemoryUpdated,
            onTabTransition = onTabTransition,
            onImageStart = onImageStart,
            onImageError = onImageError,
            onImageLimit = onImageLimit
        )

        if (!effectiveImageMode && webSearch && result.webSources.isEmpty() && lastUserText.isNotBlank()) {
            val sources = runCatching { searchWebDirect(lastUserText, language) }.getOrDefault(emptyList())
            if (sources.isNotEmpty()) {
                onSources(sources)
                return@withContext result.copy(webSources = sources)
            }
        }
        result
    }

    suspend fun enhancePrompt(
        session: AuthSession?,
        draft: String
    ): String = withContext(Dispatchers.IO) {
        val cleanDraft = draft.trim()
        if (cleanDraft.length < 3) return@withContext cleanDraft
        val gateway = resolveGatewayUrl()
        val payload = JSONObject().apply {
            put("messages", JSONArray().apply {
                put(JSONObject().apply {
                    put("role", "user")
                    put("content", cleanDraft)
                })
            })
            put("enhancePrompt", true)
        }
        val reqBuilder = Request.Builder()
            .url("$gateway/api/chat")
            .post(payload.toString().toRequestBody(jsonMedia))
        gatewayHeaders(reqBuilder, session)
        client.newCall(reqBuilder.build()).execute().use { res ->
            val rawBody = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val rawErr = runCatching { JSONObject(rawBody).optString("error") }.getOrNull()
                    ?.takeIf { it.isNotBlank() }
                throw IllegalStateException(sanitizeErrorBrand(rawErr, "IGseek HTTP ${res.code}"))
            }
            val enhanced = runCatching { JSONObject(rawBody).optString("enhanced") }.getOrDefault("").trim()
            enhanced.ifBlank { cleanDraft }
        }
    }

    private fun decodeJsonDataValue(raw: String): Any? {
        return runCatching { org.json.JSONTokener(raw).nextValue() }.getOrNull()
    }

    private fun streamChatViaGateway(
        gateway: String,
        session: AuthSession?,
        history: List<ChatMessageItem>,
        model: AiModelId,
        agent: AgentRoleId,
        webSearch: Boolean,
        reasoning: Boolean,
        councilMode: Boolean = false,
        imageMode: Boolean = false,
        memories: List<MemoryEntryItem> = emptyList(),
        attachments: List<ChatAttachment>,
        idempotencyKey: String,
        imageQuotaUsed: Int = 0,
        imageQuotaResetAt: Long = 0L,
        onDelta: (String) -> Unit,
        onReasoning: (String) -> Unit,
        onImage: (GeneratedImageItem) -> Unit,
        onNotification: (PushNotificationEvent) -> Unit = {},
        onCalendarEvent: (CalendarEventItem) -> Unit = {},
        onTaskEvent: (TaskEventItem) -> Unit = {},
        onGmailEvent: (GmailEventItem) -> Unit = {},
        onMemoryUpdated: () -> Unit = {},
        onTabTransition: (targetTab: String, reason: String) -> Unit = { _, _ -> },
        onImageStart: (title: String, prompt: String) -> Unit = { _, _ -> },
        onImageError: () -> Unit = {},
        onImageLimit: () -> Unit = {}
    ): StreamChatResult {
        val messagesJson = JSONArray()
        history.takeLast(14).forEach { msg ->
            if (msg.content.isNotBlank()) {
                messagesJson.put(JSONObject().apply {
                    put("role", if (msg.role == "user") "user" else "assistant")
                    put("content", msg.content)
                })
            }
        }
        val filesJson = JSONArray()
        attachments.forEach { att ->
            filesJson.put(JSONObject().apply {
                put("name", att.name)
                put("type", att.mimeType)
                put("dataUrl", att.dataUrl)
            })
        }

        val memoriesJson = JSONArray()
        memories.take(40).forEach { mem ->
            if (mem.content.isNotBlank()) {
                memoriesJson.put(JSONObject().apply {
                    put("id", mem.id)
                    put("kind", mem.kind)
                    put("content", mem.content.take(1500))
                })
            }
        }

        val nowZoned = ZonedDateTime.now(ZoneId.systemDefault())
        val tzOffsetMinutes = -(TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000)
        val localReadable = DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy, HH:mm", Locale.getDefault()).format(nowZoned)

        val payload = JSONObject().apply {
            put("messages", messagesJson)
            put("model", model.apiId)
            put("agent", agent.apiId)
            put("webSearch", webSearch)
            put("reasoning", reasoning)
            if (councilMode) put("councilMode", true)
            if (imageMode) put("imageMode", true)
            if (filesJson.length() > 0) put("userAttachments", filesJson)
            if (memoriesJson.length() > 0) put("clientMemories", memoriesJson)
            put("clientTimeIso", Instant.now().toString())
            put("clientLocalTime", localReadable)
            put("clientTimezone", ZoneId.systemDefault().id)
            put("clientTzOffsetMinutes", tzOffsetMinutes)
            put("imageQuota", JSONObject().apply {
                put("used", imageQuotaUsed)
                put("resetAt", imageQuotaResetAt)
            })
        }

        // Force fresh TCP stream per SSE chat request ("Connection: close") to prevent 2nd-request socket stalls
        val reqBuilder = Request.Builder()
            .url("$gateway/api/chat")
            .header("Accept", "text/event-stream")
            .header("Cache-Control", "no-cache")
            .header("Connection", "close")
            .header("X-Idempotency-Key", idempotencyKey)
            .post(payload.toString().toRequestBody(jsonMedia))
        gatewayHeaders(reqBuilder, session)

        val contentBuf = StringBuilder()
        val reasoningBuf = StringBuilder()
        val images = mutableListOf<GeneratedImageItem>()
        val calendarEvents = mutableListOf<CalendarEventItem>()
        val taskEvents = mutableListOf<TaskEventItem>()
        val gmailEvents = mutableListOf<GmailEventItem>()
        var serverError: String? = null

        val call = client.newCall(reqBuilder.build())
        activeChatCall = call
        try {
            call.execute().use { res ->
                val finalUrl = res.request.url.toString()
                if (finalUrl.contains("cookie_check", ignoreCase = true) || finalUrl.contains("accounts.google", ignoreCase = true)) {
                    throw IllegalStateException(
                        "Unable to reach IGseek API directly. Please check your internet connection and try again."
                    )
                }

                if (!res.isSuccessful) {
                    val errText = runCatching { res.body?.string().orEmpty() }.getOrDefault("")
                    val rawErr = runCatching { JSONObject(errText).optString("error") }.getOrNull()
                        ?.takeIf { it.isNotBlank() }
                    val errMsg = sanitizeErrorBrand(rawErr, "IGseek server returned HTTP ${res.code}")
                    throw IllegalStateException(errMsg)
                }

                val contentType = res.header("Content-Type").orEmpty()
                if (contentType.contains("text/html", ignoreCase = true)) {
                    throw IllegalStateException(
                        "IGseek API returned an unexpected HTML response. Please try again shortly."
                    )
                }

                val body = res.body ?: throw IllegalStateException("Пустой ответ от сервера IGseek")
                BufferedReader(InputStreamReader(body.byteStream(), StandardCharsets.UTF_8)).use { reader ->
                    var currentEvent = ""
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        if (call.isCanceled()) break
                        val rawLine = line ?: continue
                        val trimmed = rawLine.trim()
                        if (trimmed.isEmpty()) {
                            currentEvent = ""
                            continue
                        }
                        if (trimmed.startsWith(":")) continue
                        if (trimmed.startsWith("event:")) {
                            currentEvent = trimmed.removePrefix("event:").trim()
                            continue
                        }
                        if (!trimmed.startsWith("data:")) continue
                        val data = trimmed.removePrefix("data:").trim()
                        if (data.isEmpty() || data == "[DONE]") continue

                        if (currentEvent == "done") break

                        val decoded = decodeJsonDataValue(data)
                        when (currentEvent) {
                            "delta" -> {
                                val chunk = decoded as? String ?: data
                                if (chunk.isNotEmpty()) {
                                    contentBuf.append(chunk)
                                    onDelta(contentBuf.toString())
                                }
                            }
                            "reasoning" -> {
                                val chunk = decoded as? String ?: data
                                if (chunk.isNotEmpty()) {
                                    reasoningBuf.append(chunk)
                                    onReasoning(reasoningBuf.toString())
                                }
                            }
                            "image_start" -> {
                                val obj = decoded as? JSONObject
                                val title = obj?.optString("title").orEmpty().trim().ifBlank { "IGseek Image" }
                                val prompt = obj?.optString("prompt").orEmpty().trim()
                                onImageStart(title, prompt)
                            }
                            "image_error" -> {
                                onImageError()
                            }
                            "image_limit" -> {
                                onImageError()
                                onImageLimit()
                            }
                            "image" -> {
                                val obj = decoded as? JSONObject
                                val dataUrl = obj?.optString("dataUrl").orEmpty()
                                if (dataUrl.isNotBlank()) {
                                    val img = GeneratedImageItem(
                                        id = obj?.optString("id").orEmpty().ifBlank { UUID.randomUUID().toString() },
                                        title = obj?.optString("title", "IGseek Image").orEmpty().ifBlank { "IGseek Image" },
                                        dataUrl = dataUrl
                                    )
                                    images.add(img)
                                    onImage(img)
                                }
                            }
                            "calendar_event" -> {
                                val obj = decoded as? JSONObject
                                if (obj != null) {
                                    val startObj = obj.optJSONObject("start")
                                    val endObj = obj.optJSONObject("end")
                                    val startIso = obj.optString("startTime").ifBlank {
                                        startObj?.optString("dateTime").orEmpty().ifBlank { startObj?.optString("date").orEmpty() }
                                    }
                                    val endIso = obj.optString("endTime").ifBlank {
                                        endObj?.optString("dateTime").orEmpty().ifBlank { endObj?.optString("date").orEmpty() }
                                    }
                                    val remArr = obj.optJSONArray("reminderMinutes")
                                    val remMins = if (remArr != null && remArr.length() > 0) remArr.optInt(0, 10) else obj.optInt("reminderMinutes", 10)
                                    val evt = CalendarEventItem(
                                        id = obj.optString("id").ifBlank { "cal_${UUID.randomUUID().toString().take(8)}" },
                                        action = obj.optString("action").ifBlank { "create" },
                                        summary = obj.optString("summary").ifBlank { "Calendar Event" },
                                        description = obj.optString("description").takeUnless { it == "null" }.orEmpty(),
                                        location = obj.optString("location").takeUnless { it == "null" }.orEmpty(),
                                        startTime = startIso,
                                        endTime = endIso,
                                        reminderMinutes = remMins
                                    )
                                    calendarEvents.add(evt)
                                    onCalendarEvent(evt)
                                }
                            }
                            "task_event" -> {
                                val obj = decoded as? JSONObject
                                if (obj != null) {
                                    val task = TaskEventItem(
                                        id = obj.optString("id").ifBlank { "task_${UUID.randomUUID().toString().take(8)}" },
                                        action = obj.optString("action").ifBlank { "create" },
                                        title = obj.optString("title").ifBlank { "New Task" },
                                        notes = obj.optString("notes").takeUnless { it == "null" }.orEmpty(),
                                        due = obj.optString("due").takeUnless { it == "null" }.orEmpty()
                                    )
                                    taskEvents.add(task)
                                    onTaskEvent(task)
                                }
                            }
                            "gmail_event" -> {
                                val obj = decoded as? JSONObject
                                if (obj != null) {
                                    val gmail = GmailEventItem(
                                        id = obj.optString("id").ifBlank { "mail_${UUID.randomUUID().toString().take(8)}" },
                                        action = obj.optString("action").ifBlank { "send" },
                                        to = obj.optString("to").takeUnless { it == "null" }.orEmpty(),
                                        subject = obj.optString("subject").takeUnless { it == "null" }.orEmpty().ifBlank { "Email" },
                                        body = obj.optString("body").takeUnless { it == "null" }.orEmpty()
                                    )
                                    gmailEvents.add(gmail)
                                    onGmailEvent(gmail)
                                }
                            }
                            "notification_event" -> {
                                val obj = decoded as? JSONObject
                                if (obj != null) {
                                    val title = obj.optString("title").trim()
                                    val bodyText = obj.optString("body").trim()
                                    if (title.isNotBlank() || bodyText.isNotBlank()) {
                                        onNotification(
                                            PushNotificationEvent(
                                                id = obj.optString("id").ifBlank { "notif_${UUID.randomUUID().toString().take(8)}" },
                                                title = title.ifBlank { "IGseek AI" },
                                                body = bodyText,
                                                source = obj.optString("source").ifBlank { "general" },
                                                delaySeconds = obj.optInt("delaySeconds", 0),
                                                scheduledAt = obj.optString("scheduledAt").takeIf { it.isNotBlank() && it != "null" }
                                            )
                                        )
                                    }
                                }
                            }
                            "memory_updated" -> {
                                onMemoryUpdated()
                            }
                            "tab_transition_event" -> {
                                val obj = decoded as? JSONObject
                                val targetTab = obj?.optString("targetTab").orEmpty().trim()
                                val reason = obj?.optString("reason").orEmpty().trim()
                                if (targetTab.isNotBlank()) {
                                    onTabTransition(targetTab, reason)
                                }
                            }
                            "error" -> {
                                val msg = (decoded as? String)
                                    ?: (decoded as? JSONObject)?.optString("message")
                                    ?: data
                                if (msg.isNotBlank()) {
                                    serverError = msg
                                }
                                break
                            }
                            else -> {
                                val obj = decoded as? JSONObject
                                if (obj != null) {
                                    val errObj = obj.optJSONObject("error")?.optString("message")
                                    if (!errObj.isNullOrBlank()) {
                                        serverError = errObj
                                        break
                                    }
                                    val delta = obj.optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("delta")
                                    if (delta != null) {
                                        val c = delta.optString("content")
                                        if (c.isNotEmpty() && c != "null") {
                                            contentBuf.append(c)
                                            onDelta(contentBuf.toString())
                                        }
                                        val r = delta.optString("reasoning_content")
                                        if (r.isNotEmpty() && r != "null") {
                                            reasoningBuf.append(r)
                                            onReasoning(reasoningBuf.toString())
                                        }
                                    }
                                    if (obj.optString("type") == "image_generated") {
                                        val dataUrl = obj.optString("dataUrl")
                                        if (dataUrl.isNotBlank()) {
                                            val img = GeneratedImageItem(
                                                id = obj.optString("id").ifBlank { UUID.randomUUID().toString() },
                                                title = obj.optString("title", "IGseek Image"),
                                                dataUrl = dataUrl
                                            )
                                            images.add(img)
                                            onImage(img)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } catch (ce: CancellationException) {
            throw ce
        } finally {
            if (activeChatCall === call) {
                activeChatCall = null
            }
        }

        if (serverError != null && contentBuf.isEmpty() && images.isEmpty() && calendarEvents.isEmpty() && taskEvents.isEmpty() && gmailEvents.isEmpty()) {
            throw IllegalStateException(sanitizeErrorBrand(serverError))
        }
        return StreamChatResult(
            content = contentBuf.toString(),
            reasoning = reasoningBuf.toString(),
            images = images,
            webSources = emptyList(),
            calendarEvents = calendarEvents,
            taskEvents = taskEvents,
            gmailEvents = gmailEvents
        )
    }

    // ==================== AUTONOMOUS FLOW VIA BACKEND DEEPSEEK ====================

    suspend fun planFlow(session: AuthSession?, goal: String, language: String = "en"): FlowPlanResult = withContext(Dispatchers.IO) {
        val gateway = resolveGatewayUrl()
        val payload = JSONObject().apply {
            put("action", "plan")
            put("goal", goal)
            put("autonomy", "semi-auto")
            put("model", "instinct")
        }
        val reqBuilder = Request.Builder()
            .url("$gateway/api/flow")
            .header("Connection", "close")
            .post(payload.toString().toRequestBody(jsonMedia))
        gatewayHeaders(reqBuilder, session)

        runCatching {
            nonRedirectClient.newCall(reqBuilder.build()).execute().use { res ->
                if (!res.isSuccessful) throw IllegalStateException("Flow plan HTTP ${res.code}")
                val raw = res.body?.string().orEmpty()
                val obj = JSONObject(raw)
                val planObj = obj.optJSONObject("plan") ?: obj
                val stepsArr = planObj.optJSONArray("steps") ?: JSONArray()
                val steps = mutableListOf<FlowStepItem>()
                for (i in 0 until stepsArr.length()) {
                    val s = stepsArr.optJSONObject(i) ?: continue
                    steps.add(
                        FlowStepItem(
                            id = s.optString("id").ifBlank { "step_${i + 1}" },
                            title = s.optString("title").ifBlank { "Шаг ${i + 1}" },
                            description = s.optString("description"),
                            tool = s.optString("tool").ifBlank { "analyze" },
                            requiresApproval = s.optBoolean("requiresApproval", false)
                        )
                    )
                }
                if (steps.isNotEmpty()) {
                    return@withContext FlowPlanResult(
                        title = planObj.optString("title").ifBlank { goal.take(60) },
                        steps = steps
                    )
                }
            }
        }

        FlowPlanResult(
            title = goal.take(60),
            steps = if (language == "en") {
                listOf(
                    FlowStepItem("s1", "Analyze goal & requirements", "Define structure and criteria", "analyze"),
                    FlowStepItem("s2", "Gather facts & context", "Collect relevant sources", "web_search"),
                    FlowStepItem("s3", "Produce final deliverable", "Format result in Markdown", "write")
                )
            } else {
                listOf(
                    FlowStepItem("s1", "Анализ цели и требований", "Определение ключевых критериев успеха и структуры задачи", "analyze"),
                    FlowStepItem("s2", "Сбор данных и фактов", "Поиск актуальной информации и лучших практик по теме", "web_search"),
                    FlowStepItem("s3", "Подготовка итогового решения", "Формирование структурированного результата в Markdown", "write")
                )
            }
        )
    }

    suspend fun executeFlowStep(
        session: AuthSession?,
        goal: String,
        step: FlowStepItem,
        previousOutputs: List<Pair<String, String>>,
        language: String = "en"
    ): String = withContext(Dispatchers.IO) {
        val gateway = resolveGatewayUrl()
        val prevJson = JSONArray()
        previousOutputs.forEach { (title, output) ->
            prevJson.put(JSONObject().apply {
                put("title", title)
                put("tool", "write")
                put("status", "done")
                put("output", output.take(1500))
            })
        }
        val payload = JSONObject().apply {
            put("action", "run_step")
            put("step", JSONObject().apply {
                put("id", step.id)
                put("title", step.title)
                put("description", step.description)
                put("tool", step.tool)
                put("requiresApproval", step.requiresApproval)
            })
            put("taskContext", JSONObject().apply {
                put("goal", goal)
                put("autonomy", "semi-auto")
                put("model", "instinct")
                put("previousSteps", prevJson)
            })
        }
        val reqBuilder = Request.Builder()
            .url("$gateway/api/flow")
            .header("Connection", "close")
            .post(payload.toString().toRequestBody(jsonMedia))
        gatewayHeaders(reqBuilder, session)

        nonRedirectClient.newCall(reqBuilder.build()).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val rawErr = runCatching { JSONObject(raw).optString("error") }.getOrNull()?.takeIf { it.isNotBlank() }
                val errMsg = sanitizeErrorBrand(rawErr, "IGseek Flow error (${res.code})")
                throw IllegalStateException(errMsg)
            }
            val obj = JSONObject(raw)
            val stepRes = obj.optJSONObject("stepResult")
            stepRes?.optString("output")?.takeIf { it.isNotBlank() }
                ?: stepRes?.optString("error")?.takeIf { it.isNotBlank() }?.let { sanitizeErrorBrand(it) }
                ?: if (language == "en") "Step completed." else "Шаг выполнен."
        }
    }

    // ==================== ENGINE CODE BUILDER VIA BACKEND DEEPSEEK ====================

    suspend fun generateEngineProject(prompt: String, language: String = "en"): EngineProjectItem = withContext(Dispatchers.IO) {
        val sysPrompt = """
            You are IGseek Engine — an elite full-stack code generator.
            Generate a clean, complete multi-file starter project for the user's prompt.
            Return ONLY valid JSON:
            {"title":"Project Name","files":[{"path":"index.html","content":"..."},{"path":"styles.css","content":"..."},{"path":"app.js","content":"..."}]}
            Keep code concise, modern, and production-ready (2 to 4 files).
            User prompt: $prompt
        """.trimIndent()

        val gateway = resolveGatewayUrl()
        val streamed = streamChatViaGateway(
            gateway = gateway,
            session = null,
            history = listOf(
                ChatMessageItem(
                    id = "eng_prompt",
                    chatId = "eng",
                    role = "user",
                    content = sysPrompt,
                    createdAtMs = System.currentTimeMillis()
                )
            ),
            model = AiModelId.INSTINCT,
            agent = AgentRoleId.CODER,
            webSearch = false,
            reasoning = false,
            attachments = emptyList(),
            idempotencyKey = UUID.randomUUID().toString(),
            onDelta = {},
            onReasoning = {},
            onImage = {}
        )

        val raw = streamed.content
        val parsed = extractJsonObject(raw)
        val files = mutableListOf<EngineFileItem>()
        var title = prompt.take(48)

        if (parsed != null) {
            title = parsed.optString("title").ifBlank { title }
            val arr = parsed.optJSONArray("files")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val f = arr.optJSONObject(i) ?: continue
                    val path = f.optString("path").trim()
                    val content = f.optString("content")
                    if (path.isNotBlank() && content.isNotBlank()) {
                        files.add(EngineFileItem(path = path, content = content))
                    }
                }
            }
        }

        if (files.isEmpty()) {
            files.add(EngineFileItem(path = "README.md", content = raw.ifBlank { "# $title\n\nПроект создан в IGseek Engine." }))
        }

        EngineProjectItem(
            id = "eng_${UUID.randomUUID().toString().replace("-", "").take(12)}",
            title = title,
            prompt = prompt,
            activeFile = files.first().path,
            files = files,
            updatedAtMs = System.currentTimeMillis()
        )
    }

    // ==================== SUBSCRIPTION LICENSE KEY REDEMPTION ====================

    private fun isSafeGatewayRedirectTarget(url: String, originalHost: String): Boolean {
        val lower = url.lowercase(Locale.ROOT)
        if (!lower.startsWith("https://")) return false
        if (lower.contains("accounts.google.") || lower.contains("cookie_check")) return false
        val targetHost = runCatching { java.net.URI(url).host?.lowercase(Locale.ROOT).orEmpty() }.getOrDefault("")
        val orig = originalHost.lowercase(Locale.ROOT)
        return targetHost == orig || targetHost.endsWith(".igseek.app") || targetHost.endsWith(".vercel.app")
    }

    private fun executeGatewayCall(
        initialReq: Request,
        session: AuthSession?,
        method: String,
        jsonBody: String? = null
    ): okhttp3.Response {
        var currentReq = initialReq
        val origHost = initialReq.url.host
        repeat(4) {
            val res = nonRedirectClient.newCall(currentReq).execute()
            if (res.code !in setOf(301, 302, 303, 307, 308)) {
                return res
            }
            val location = res.header("Location")?.trim().orEmpty()
            val resolvedUrl = if (location.isNotBlank()) {
                currentReq.url.resolve(location)?.toString().orEmpty()
            } else ""
            res.close()
            if (resolvedUrl.isBlank() || !isSafeGatewayRedirectTarget(resolvedUrl, origHost)) {
                throw IllegalStateException("IGseek gateway redirect blocked")
            }
            val preservePost = res.code == 307 || res.code == 308
            val nextBuilder = Request.Builder().url(resolvedUrl)
            if (method.equals("POST", ignoreCase = true) && preservePost && jsonBody != null) {
                nextBuilder.post(jsonBody.toRequestBody(jsonMedia))
            } else {
                nextBuilder.get()
            }
            currentReq = gatewayHeaders(nextBuilder, session).build()
        }
        return nonRedirectClient.newCall(currentReq).execute()
    }

    private fun parseSubscriptionJson(obj: JSONObject): SubscriptionInfo = SubscriptionInfo(
        plan = obj.optString("plan", "free"),
        isPro = obj.optBoolean("isPro", false),
        status = obj.optString("status", "free"),
        daysLeft = obj.optInt("daysLeft", 0),
        expiresAt = obj.optString("expiresAt").takeIf { it.isNotBlank() && it != "null" },
        lastKeyId = obj.optString("lastKeyId").takeIf { it.isNotBlank() && it != "null" },
        durationDays = obj.optInt("durationDays", 30),
        proof = obj.optString("proof").takeIf { it.isNotBlank() && it != "null" }
    )

    suspend fun getSubscriptionDetailed(session: AuthSession): SubscriptionFetchResult = withContext(Dispatchers.IO) {
        if (session.isGuest || session.idToken.isBlank()) {
            return@withContext SubscriptionFetchResult(subscription = SubscriptionInfo())
        }
        val gateway = resolveGatewayUrl()
        val req = gatewayHeaders(Request.Builder().url("$gateway/api/subscription").get(), session).build()
        runCatching {
            executeGatewayCall(req, session, "GET").use { res ->
                if (res.code == 401) {
                    return@use SubscriptionFetchResult(unauthorized = true)
                }
                if (res.code == 429 || res.code >= 500) {
                    return@use SubscriptionFetchResult(transientError = true)
                }
                if (!res.isSuccessful) {
                    return@use SubscriptionFetchResult(transientError = true)
                }
                SubscriptionFetchResult(
                    subscription = parseSubscriptionJson(JSONObject(res.body?.string().orEmpty()))
                )
            }
        }.getOrElse {
            SubscriptionFetchResult(transientError = true)
        }
    }

    suspend fun getSubscription(session: AuthSession): SubscriptionInfo? =
        getSubscriptionDetailed(session).subscription

    suspend fun redeemLicenseKey(session: AuthSession, rawKey: String): RedeemLicenseResult = withContext(Dispatchers.IO) {
        val gateway = resolveGatewayUrl()
        val payload = JSONObject().apply {
            put("action", "redeem")
            put("key", rawKey.trim())
        }
        val bodyStr = payload.toString()
        val req = gatewayHeaders(
            Request.Builder()
                .url("$gateway/api/subscription")
                .post(bodyStr.toRequestBody(jsonMedia)),
            session
        ).build()
        executeGatewayCall(req, session, "POST", bodyStr).use { res ->
            val raw = res.body?.string().orEmpty()
            val obj = runCatching { JSONObject(raw) }.getOrNull()
            if (!res.isSuccessful) {
                val rawErr = obj?.optString("error")?.ifBlank { null }
                val errMsg = sanitizeErrorBrand(rawErr, "Failed to activate IGseek key (${res.code})")
                throw IllegalStateException(errMsg)
            }
            val subObj = obj?.optJSONObject("subscription")
                ?: throw IllegalStateException("Сервер вернул некорректный ответ подписки")
            val synced = obj.optBoolean("profileSynced", true)
            RedeemLicenseResult(
                subscription = parseSubscriptionJson(subObj),
                profileSynced = synced
            )
        }
    }

    private fun extractJsonObject(raw: String): JSONObject? {
        val cleaned = raw
            .replace(Regex("^```(?:json)?\\s*", RegexOption.MULTILINE), "")
            .replace(Regex("```\\s*$", RegexOption.MULTILINE), "")
            .trim()
        runCatching { return JSONObject(cleaned) }
        val start = cleaned.indexOf('{')
        val end = cleaned.lastIndexOf('}')
        if (start >= 0 && end > start) {
            runCatching { return JSONObject(cleaned.substring(start, end + 1)) }
        }
        return null
    }
}
