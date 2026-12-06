package app.igseek.mobile.data.local

import android.content.ContentValues
import android.content.Context
import android.content.SharedPreferences
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import app.igseek.mobile.BuildConfig
import app.igseek.mobile.data.models.AccentPresetId
import app.igseek.mobile.data.models.AuthSession
import app.igseek.mobile.data.models.CalendarEventItem
import app.igseek.mobile.data.models.ChatMessageItem
import app.igseek.mobile.data.models.ChatThread
import app.igseek.mobile.data.models.EngineFileItem
import app.igseek.mobile.data.models.EngineProjectItem
import app.igseek.mobile.data.models.GeneratedImageItem
import app.igseek.mobile.data.models.GmailEventItem
import app.igseek.mobile.data.models.IGseekTab
import app.igseek.mobile.data.models.LibraryFileItem
import app.igseek.mobile.data.models.MemoryEntryItem
import app.igseek.mobile.data.models.MessageVariant
import app.igseek.mobile.data.models.MobileLayoutPrefs
import app.igseek.mobile.data.models.OutboxQueuedMessage
import app.igseek.mobile.data.models.ProjectFolder
import app.igseek.mobile.data.models.SubscriptionInfo
import app.igseek.mobile.data.models.TaskEventItem
import app.igseek.mobile.data.models.WebSourceItem
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

class LocalStore(context: Context) : SQLiteOpenHelper(context, "igseek_mobile.db", null, 4) {

    private val prefs: SharedPreferences = createSecurePrefs(context)

    init {
        ImageBlobStore.init(context)
    }

    private fun createSecurePrefs(context: Context): SharedPreferences {
        return runCatching {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                "igseek_secure_prefs",
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        }.getOrElse {
            context.getSharedPreferences("igseek_fallback_prefs", Context.MODE_PRIVATE)
        }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS chats (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL,
                is_saved INTEGER NOT NULL DEFAULT 0,
                project_id TEXT
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                reasoning TEXT NOT NULL,
                images_json TEXT NOT NULL,
                sources_json TEXT NOT NULL DEFAULT '[]',
                calendar_events_json TEXT NOT NULL DEFAULT '[]',
                task_events_json TEXT NOT NULL DEFAULT '[]',
                gmail_events_json TEXT NOT NULL DEFAULT '[]',
                attachments_json TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                is_queued_offline INTEGER NOT NULL,
                is_error INTEGER NOT NULL,
                is_bookmarked INTEGER NOT NULL DEFAULT 0,
                variants_json TEXT NOT NULL DEFAULT '[]',
                active_variant_index INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS outbox (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                message_id TEXT NOT NULL,
                text TEXT NOT NULL,
                model_id TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                web_search INTEGER NOT NULL,
                reasoning INTEGER NOT NULL,
                image_mode INTEGER NOT NULL DEFAULT 0,
                idempotency_key TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS engine_projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                prompt TEXT NOT NULL,
                active_file TEXT NOT NULL,
                files_json TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS kv_cache (
                k TEXT PRIMARY KEY,
                v TEXT NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at_ms INTEGER NOT NULL)")
            db.execSQL("CREATE TABLE IF NOT EXISTS engine_projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, prompt TEXT NOT NULL, active_file TEXT NOT NULL, files_json TEXT NOT NULL, updated_at_ms INTEGER NOT NULL)")
            runCatching { db.execSQL("ALTER TABLE chats ADD COLUMN is_saved INTEGER NOT NULL DEFAULT 0") }
            runCatching { db.execSQL("ALTER TABLE chats ADD COLUMN project_id TEXT") }
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN sources_json TEXT NOT NULL DEFAULT '[]'") }
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN is_bookmarked INTEGER NOT NULL DEFAULT 0") }
            runCatching { db.execSQL("ALTER TABLE outbox ADD COLUMN image_mode INTEGER NOT NULL DEFAULT 0") }
        }
        if (oldVersion < 3) {
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN calendar_events_json TEXT NOT NULL DEFAULT '[]'") }
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN task_events_json TEXT NOT NULL DEFAULT '[]'") }
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN gmail_events_json TEXT NOT NULL DEFAULT '[]'") }
        }
        if (oldVersion < 4) {
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN variants_json TEXT NOT NULL DEFAULT '[]'") }
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN active_variant_index INTEGER NOT NULL DEFAULT 0") }
        }
    }

    // ==================== OFFICIAL BACKEND GATEWAY & SESSION ====================

    fun getServerBaseUrl(): String {
        return BuildConfig.DEFAULT_API_BASE_URL.trim().trimEnd('/')
    }

    fun setServerBaseUrl(@Suppress("UNUSED_PARAMETER") url: String) {
        // Server endpoint is locked to the official IGseek backend to protect subscription tiers.
        prefs.edit().remove("server_base_url").apply()
    }

    fun saveSession(session: AuthSession) {
        val obj = JSONObject().apply {
            put("uid", session.uid)
            put("email", session.email)
            put("displayName", session.displayName)
            put("idToken", session.idToken)
            put("refreshToken", session.refreshToken)
            put("expiresAtMs", session.expiresAtMs)
            put("isGuest", session.isGuest)
        }
        prefs.edit().putString("auth_session", obj.toString()).apply()
    }

    fun loadSession(): AuthSession? {
        val raw = prefs.getString("auth_session", null) ?: return null
        return runCatching {
            val o = JSONObject(raw)
            AuthSession(
                uid = o.optString("uid"),
                email = o.optString("email"),
                displayName = o.optString("displayName"),
                idToken = o.optString("idToken"),
                refreshToken = o.optString("refreshToken"),
                expiresAtMs = o.optLong("expiresAtMs", 0L),
                isGuest = o.optBoolean("isGuest", false)
            )
        }.getOrNull()?.takeIf { it.uid.isNotBlank() }
    }

    fun clearSession() {
        prefs.edit().remove("auth_session").apply()
    }

    fun saveSubscription(uid: String?, sub: SubscriptionInfo) {
        if (uid.isNullOrBlank()) return
        val key = "sub_cache_v1_$uid"
        if (!sub.isPro) {
            prefs.edit().remove(key).apply()
            return
        }
        val expMs = sub.expiresAt?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrDefault(0L) } ?: 0L
        if (expMs in 1..System.currentTimeMillis()) {
            prefs.edit().remove(key).apply()
            return
        }
        val obj = JSONObject().apply {
            put("plan", sub.plan)
            put("isPro", sub.isPro)
            put("status", sub.status)
            put("daysLeft", sub.daysLeft)
            put("expiresAt", sub.expiresAt ?: JSONObject.NULL)
            put("lastKeyId", sub.lastKeyId ?: JSONObject.NULL)
            put("durationDays", sub.durationDays)
            put("proof", sub.proof ?: JSONObject.NULL)
        }
        prefs.edit().putString(key, obj.toString()).apply()
    }

    fun loadSubscription(uid: String?): SubscriptionInfo? {
        if (uid.isNullOrBlank()) return null
        val key = "sub_cache_v1_$uid"
        val raw = prefs.getString(key, null) ?: return null
        return runCatching {
            val o = JSONObject(raw)
            val isPro = o.optBoolean("isPro", false)
            if (!isPro) return@runCatching null
            val expiresAt = o.optString("expiresAt").takeIf { it.isNotBlank() && it != "null" }
            val now = System.currentTimeMillis()
            val expMs = expiresAt?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrDefault(0L) } ?: 0L
            if (expMs > 0L && expMs <= now) {
                prefs.edit().remove(key).apply()
                return@runCatching null
            }
            val daysLeft = if (expMs > now) {
                ((expMs - now) / 86_400_000L).toInt().coerceAtLeast(1)
            } else {
                o.optInt("daysLeft", 30)
            }
            SubscriptionInfo(
                plan = "pro",
                isPro = true,
                status = "active",
                daysLeft = daysLeft,
                expiresAt = expiresAt,
                lastKeyId = o.optString("lastKeyId").takeIf { it.isNotBlank() && it != "null" },
                durationDays = o.optInt("durationDays", 30),
                proof = o.optString("proof").takeIf { it.isNotBlank() && it != "null" }
            )
        }.getOrNull()
    }

    fun getLastSyncedUid(): String? = prefs.getString("last_synced_uid", null)

    fun setLastSyncedUid(uid: String) {
        prefs.edit().putString("last_synced_uid", uid).apply()
    }

    fun clearAllUserData() {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("projects", null, null)
            db.delete("chats", null, null)
            db.delete("messages", null, null)
            db.delete("outbox", null, null)
            db.delete("engine_projects", null, null)
            db.delete("kv_cache", null, null)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        prefs.edit()
            .remove("last_synced_uid")
            .remove("local_email_accounts_v1")
            .apply()
    }

    // ==================== OAUTH STATE ====================

    fun savePendingOAuthState(state: String) {
        prefs.edit().putString("pending_oauth_state", state).apply()
    }

    fun consumePendingOAuthState(): String? {
        val state = prefs.getString("pending_oauth_state", null)
        prefs.edit().remove("pending_oauth_state").apply()
        return state
    }

    fun savePendingOAuthSessionId(sessionId: String) {
        prefs.edit().putString("pending_oauth_session_id", sessionId).apply()
    }

    fun consumePendingOAuthSessionId(): String? {
        val sessionId = prefs.getString("pending_oauth_session_id", null)
        prefs.edit().remove("pending_oauth_session_id").apply()
        return sessionId
    }

    // ==================== LAYOUT PREFERENCES ====================

    fun saveLayoutPrefs(layout: MobileLayoutPrefs) {
        val tabs = JSONArray().apply { layout.tabOrder.forEach { put(it.key) } }
        val obj = JSONObject().apply {
            put("darkTheme", layout.darkTheme)
            put("accent", layout.accent.id)
            put("language", layout.language)
            put("compactDensity", layout.compactDensity)
            put("showQuickPrompts", layout.showQuickPrompts)
            put("showBottomBar", layout.showBottomBar)
            put("biometricLockEnabled", layout.biometricLockEnabled)
            put("hapticsEnabled", layout.hapticsEnabled)
            put("notificationsEnabled", layout.notificationsEnabled)
            put("tabOrder", tabs)
        }
        prefs.edit().putString("layout_prefs", obj.toString()).apply()
    }

    fun loadLayoutPrefs(): MobileLayoutPrefs {
        val raw = prefs.getString("layout_prefs", null) ?: return MobileLayoutPrefs()
        return runCatching {
            val o = JSONObject(raw)
            val tabsArr = o.optJSONArray("tabOrder")
            val parsedTabs = mutableListOf<IGseekTab>()
            if (tabsArr != null) {
                for (i in 0 until tabsArr.length()) {
                    val key = tabsArr.optString(i)
                    IGseekTab.entries.firstOrNull { it.key == key }?.let {
                        if (it !in parsedTabs) parsedTabs.add(it)
                    }
                }
            }
            val defaultBar = listOf(IGseekTab.CHAT, IGseekTab.FLOW, IGseekTab.LIBRARY, IGseekTab.ENGINE)
            val effectiveTabs = if (parsedTabs.size >= 2) parsedTabs.take(5) else defaultBar
            MobileLayoutPrefs(
                darkTheme = o.optBoolean("darkTheme", false),
                accent = AccentPresetId.fromId(o.optString("accent")),
                language = o.optString("language", "en").ifBlank { "en" },
                compactDensity = o.optBoolean("compactDensity", false),
                showQuickPrompts = o.optBoolean("showQuickPrompts", true),
                showBottomBar = o.optBoolean("showBottomBar", true),
                biometricLockEnabled = o.optBoolean("biometricLockEnabled", false),
                hapticsEnabled = o.optBoolean("hapticsEnabled", true),
                notificationsEnabled = o.optBoolean("notificationsEnabled", true),
                tabOrder = effectiveTabs
            )
        }.getOrDefault(MobileLayoutPrefs())
    }

    // ==================== PROJECTS ====================

    fun upsertProject(project: ProjectFolder) {
        val cv = ContentValues().apply {
            put("id", project.id)
            put("name", project.name)
            put("updated_at_ms", project.updatedAtMs)
        }
        writableDatabase.insertWithOnConflict("projects", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listProjects(): List<ProjectFolder> {
        val out = mutableListOf<ProjectFolder>()
        readableDatabase.rawQuery("SELECT id, name, updated_at_ms FROM projects ORDER BY updated_at_ms DESC", null).use { c ->
            while (c.moveToNext()) {
                out.add(ProjectFolder(c.getString(0), c.getString(1), c.getLong(2)))
            }
        }
        return out
    }

    fun deleteProject(projectId: String) {
        writableDatabase.execSQL("UPDATE chats SET project_id = NULL WHERE project_id = ?", arrayOf(projectId))
        writableDatabase.delete("projects", "id = ?", arrayOf(projectId))
    }

    // ==================== CHATS & MESSAGES ====================

    fun upsertChat(chat: ChatThread) {
        val cv = ContentValues().apply {
            put("id", chat.id)
            put("title", chat.title)
            put("updated_at_ms", chat.updatedAtMs)
            put("is_saved", if (chat.isSaved) 1 else 0)
            if (chat.projectId != null) put("project_id", chat.projectId) else putNull("project_id")
        }
        writableDatabase.insertWithOnConflict("chats", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listChats(): List<ChatThread> {
        val out = mutableListOf<ChatThread>()
        readableDatabase.rawQuery(
            "SELECT id, title, updated_at_ms, is_saved, project_id FROM chats ORDER BY updated_at_ms DESC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    ChatThread(
                        id = c.getString(0),
                        title = c.getString(1),
                        updatedAtMs = c.getLong(2),
                        isSaved = c.getInt(3) == 1,
                        projectId = if (c.isNull(4)) null else c.getString(4)
                    )
                )
            }
        }
        return out
    }

    fun renameChat(chatId: String, title: String, updatedAtMs: Long = System.currentTimeMillis()) {
        val values = ContentValues().apply {
            put("title", title.take(120))
            put("updated_at_ms", updatedAtMs)
        }
        writableDatabase.update("chats", values, "id = ?", arrayOf(chatId))
    }

    fun deleteChat(chatId: String) {
        writableDatabase.delete("messages", "chat_id = ?", arrayOf(chatId))
        writableDatabase.delete("outbox", "chat_id = ?", arrayOf(chatId))
        writableDatabase.delete("chats", "id = ?", arrayOf(chatId))
    }

    fun upsertMessage(msg: ChatMessageItem) {
        val imgsJson = JSONArray().apply {
            msg.images.forEach { img ->
                put(JSONObject().apply {
                    put("id", img.id)
                    put("title", img.title)
                    put("dataUrl", ImageBlobStore.externalize(img.dataUrl))
                })
            }
        }.toString()
        val sourcesJson = JSONArray().apply {
            msg.webSources.forEach { s ->
                put(JSONObject().apply {
                    put("title", s.title)
                    put("url", s.url)
                    put("snippet", s.snippet)
                })
            }
        }.toString()
        val calJson = JSONArray().apply {
            msg.calendarEvents.forEach { e ->
                put(JSONObject().apply {
                    put("id", e.id)
                    put("action", e.action)
                    put("summary", e.summary)
                    put("description", e.description)
                    put("location", e.location)
                    put("startTime", e.startTime)
                    put("endTime", e.endTime)
                    put("reminderMinutes", e.reminderMinutes)
                    put("confirmed", e.confirmed)
                })
            }
        }.toString()
        val tasksJson = JSONArray().apply {
            msg.taskEvents.forEach { t ->
                put(JSONObject().apply {
                    put("id", t.id)
                    put("action", t.action)
                    put("title", t.title)
                    put("notes", t.notes)
                    put("due", t.due)
                    put("confirmed", t.confirmed)
                })
            }
        }.toString()
        val gmailJson = JSONArray().apply {
            msg.gmailEvents.forEach { g ->
                put(JSONObject().apply {
                    put("id", g.id)
                    put("action", g.action)
                    put("to", g.to)
                    put("subject", g.subject)
                    put("body", g.body)
                    put("confirmed", g.confirmed)
                })
            }
        }.toString()
        val attJson = JSONArray().apply { msg.attachmentNames.forEach { put(it) } }.toString()
        val variantsJson = JSONArray().apply {
            msg.variants.forEach { v ->
                put(JSONObject().apply {
                    put("content", v.content)
                    put("reasoning", v.reasoning)
                    put("createdAtMs", v.createdAtMs)
                    put("images", JSONArray().apply {
                        v.images.forEach { img ->
                            put(JSONObject().apply {
                                put("id", img.id)
                                put("title", img.title)
                                put("dataUrl", ImageBlobStore.externalize(img.dataUrl))
                            })
                        }
                    })
                    put("webSources", JSONArray().apply {
                        v.webSources.forEach { s ->
                            put(JSONObject().apply {
                                put("title", s.title)
                                put("url", s.url)
                                put("snippet", s.snippet)
                            })
                        }
                    })
                })
            }
        }.toString()

        val cv = ContentValues().apply {
            put("id", msg.id)
            put("chat_id", msg.chatId)
            put("role", msg.role)
            put("content", msg.content)
            put("reasoning", msg.reasoning)
            put("images_json", imgsJson)
            put("sources_json", sourcesJson)
            put("calendar_events_json", calJson)
            put("task_events_json", tasksJson)
            put("gmail_events_json", gmailJson)
            put("attachments_json", attJson)
            put("created_at_ms", msg.createdAtMs)
            put("is_queued_offline", if (msg.isQueuedOffline) 1 else 0)
            put("is_error", if (msg.isError) 1 else 0)
            put("is_bookmarked", if (msg.isBookmarked) 1 else 0)
            put("variants_json", variantsJson)
            put("active_variant_index", msg.activeVariantIndex)
        }
        writableDatabase.insertWithOnConflict("messages", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listMessages(chatId: String): List<ChatMessageItem> =
        queryMessagesSafely("chat_id = ?", arrayOf(chatId), "created_at_ms ASC")

    fun getMessage(messageId: String): ChatMessageItem? =
        queryMessagesSafely("id = ?", arrayOf(messageId), "created_at_ms ASC").firstOrNull()

    fun listBookmarkedMessages(): List<ChatMessageItem> =
        queryMessagesSafely("is_bookmarked = 1", null, "created_at_ms DESC")

    private val messageColumns = listOf(
        "id", "chat_id", "role", "content", "reasoning", "images_json", "sources_json", "attachments_json",
        "created_at_ms", "is_queued_offline", "is_error", "is_bookmarked", "calendar_events_json",
        "task_events_json", "gmail_events_json", "variants_json", "active_variant_index"
    )

    @Volatile
    private var oversizedRowsRepaired = false

    /**
     * Reads messages without ever crashing on rows bigger than the 2 MB CursorWindow
     * (old builds stored multi-MB base64 photos inline). Oversized rows are repaired once by moving
     * their images to files; if a row is still too big, heavy columns are truncated for display.
     */
    private fun queryMessagesSafely(where: String, args: Array<String>?, orderBy: String): List<ChatMessageItem> {
        repairOversizedMessageRows()
        val direct = runCatching {
            val out = mutableListOf<ChatMessageItem>()
            readableDatabase.rawQuery(
                "SELECT ${messageColumns.joinToString(", ")} FROM messages WHERE $where ORDER BY $orderBy",
                args
            ).use { c ->
                while (c.moveToNext()) {
                    out.add(readMessageCursor(c))
                }
            }
            out
        }
        direct.getOrNull()?.let { return it }
        val guardedColumns = messageColumns.joinToString(", ") { col ->
            when (col) {
                "content", "reasoning" -> "substr($col, 1, 200000) AS $col"
                "images_json", "variants_json", "attachments_json", "sources_json",
                "calendar_events_json", "task_events_json", "gmail_events_json" ->
                    "CASE WHEN length($col) > 250000 THEN '[]' ELSE $col END AS $col"
                else -> col
            }
        }
        return runCatching {
            val out = mutableListOf<ChatMessageItem>()
            readableDatabase.rawQuery(
                "SELECT $guardedColumns FROM messages WHERE $where ORDER BY $orderBy",
                args
            ).use { c ->
                while (c.moveToNext()) {
                    runCatching { readMessageCursor(c) }.getOrNull()?.let { out.add(it) }
                }
            }
            out
        }.getOrDefault(emptyList())
    }

    private fun repairOversizedMessageRows() {
        if (oversizedRowsRepaired) return
        oversizedRowsRepaired = true
        runCatching {
            val ids = mutableListOf<String>()
            readableDatabase.rawQuery(
                "SELECT id FROM messages WHERE length(images_json) + length(variants_json) > 120000",
                null
            ).use { c ->
                while (c.moveToNext()) ids.add(c.getString(0))
            }
            for (id in ids) {
                runCatching {
                    val imagesJson = readLongColumn(id, "images_json")
                    val variantsJson = readLongColumn(id, "variants_json")
                    val cv = ContentValues().apply {
                        put("images_json", externalizeImageArray(JSONArray(imagesJson.ifBlank { "[]" })).toString())
                        val variantsArr = JSONArray(variantsJson.ifBlank { "[]" })
                        for (i in 0 until variantsArr.length()) {
                            val v = variantsArr.optJSONObject(i) ?: continue
                            val vImgs = v.optJSONArray("images") ?: continue
                            v.put("images", externalizeImageArray(vImgs))
                        }
                        put("variants_json", variantsArr.toString())
                    }
                    writableDatabase.update("messages", cv, "id = ?", arrayOf(id))
                }
            }
        }
    }

    private fun externalizeImageArray(arr: JSONArray): JSONArray {
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val url = o.optString("dataUrl")
            if (url.isNotBlank()) o.put("dataUrl", ImageBlobStore.externalize(url))
        }
        return arr
    }

    /** Reads a TEXT column in 300k-char slices so a single value never has to fit one CursorWindow. */
    private fun readLongColumn(id: String, column: String): String {
        val total = readableDatabase.rawQuery(
            "SELECT length($column) FROM messages WHERE id = ?",
            arrayOf(id)
        ).use { c -> if (c.moveToFirst()) c.getLong(0) else 0L }
        val sb = StringBuilder()
        val chunk = 300_000L
        var start = 1L
        while (start <= total) {
            readableDatabase.rawQuery(
                "SELECT substr($column, $start, $chunk) FROM messages WHERE id = ?",
                arrayOf(id)
            ).use { c -> if (c.moveToFirst()) sb.append(c.getString(0).orEmpty()) }
            start += chunk
        }
        return sb.toString()
    }

    fun deleteMessage(messageId: String) {
        writableDatabase.delete("messages", "id = ?", arrayOf(messageId))
    }

    private fun readMessageCursor(c: android.database.Cursor): ChatMessageItem {
        val imgs = mutableListOf<GeneratedImageItem>()
        runCatching {
            val arr = JSONArray(c.getString(5))
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                imgs.add(GeneratedImageItem(o.optString("id"), o.optString("title"), ImageBlobStore.resolve(o.optString("dataUrl"))))
            }
        }
        val sources = mutableListOf<WebSourceItem>()
        runCatching {
            val arr = JSONArray(c.getString(6))
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                sources.add(WebSourceItem(o.optString("title"), o.optString("url"), o.optString("snippet")))
            }
        }
        val atts = mutableListOf<String>()
        runCatching {
            val arr = JSONArray(c.getString(7))
            for (i in 0 until arr.length()) atts.add(arr.optString(i))
        }
        val calEvents = mutableListOf<CalendarEventItem>()
        if (c.columnCount > 12) {
            runCatching {
                val arr = JSONArray(c.getString(12) ?: "[]")
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    calEvents.add(
                        CalendarEventItem(
                            id = o.optString("id"),
                            action = o.optString("action", "create"),
                            summary = o.optString("summary", "Calendar Event"),
                            description = o.optString("description"),
                            location = o.optString("location"),
                            startTime = o.optString("startTime"),
                            endTime = o.optString("endTime"),
                            reminderMinutes = o.optInt("reminderMinutes", 10),
                            confirmed = o.optBoolean("confirmed", false)
                        )
                    )
                }
            }
        }
        val taskEvents = mutableListOf<TaskEventItem>()
        if (c.columnCount > 13) {
            runCatching {
                val arr = JSONArray(c.getString(13) ?: "[]")
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    taskEvents.add(
                        TaskEventItem(
                            id = o.optString("id"),
                            action = o.optString("action", "create"),
                            title = o.optString("title", "Task"),
                            notes = o.optString("notes"),
                            due = o.optString("due"),
                            confirmed = o.optBoolean("confirmed", false)
                        )
                    )
                }
            }
        }
        val gmailEvents = mutableListOf<GmailEventItem>()
        if (c.columnCount > 14) {
            runCatching {
                val arr = JSONArray(c.getString(14) ?: "[]")
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    gmailEvents.add(
                        GmailEventItem(
                            id = o.optString("id"),
                            action = o.optString("action", "send"),
                            to = o.optString("to"),
                            subject = o.optString("subject"),
                            body = o.optString("body"),
                            confirmed = o.optBoolean("confirmed", false)
                        )
                    )
                }
            }
        }
        val variants = mutableListOf<MessageVariant>()
        if (c.columnCount > 15) {
            runCatching {
                val arr = JSONArray(c.getString(15) ?: "[]")
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val vImgs = mutableListOf<GeneratedImageItem>()
                    val imgArr = o.optJSONArray("images")
                    if (imgArr != null) {
                        for (j in 0 until imgArr.length()) {
                            val io = imgArr.optJSONObject(j) ?: continue
                            vImgs.add(GeneratedImageItem(io.optString("id"), io.optString("title"), ImageBlobStore.resolve(io.optString("dataUrl"))))
                        }
                    }
                    val vSources = mutableListOf<WebSourceItem>()
                    val srcArr = o.optJSONArray("webSources")
                    if (srcArr != null) {
                        for (j in 0 until srcArr.length()) {
                            val so = srcArr.optJSONObject(j) ?: continue
                            vSources.add(WebSourceItem(so.optString("title"), so.optString("url"), so.optString("snippet")))
                        }
                    }
                    variants.add(
                        MessageVariant(
                            content = o.optString("content"),
                            reasoning = o.optString("reasoning"),
                            images = vImgs,
                            webSources = vSources,
                            createdAtMs = o.optLong("createdAtMs", c.getLong(8))
                        )
                    )
                }
            }
        }
        val activeVariantIdx = if (c.columnCount > 16) c.getInt(16) else 0
        return ChatMessageItem(
            id = c.getString(0),
            chatId = c.getString(1),
            role = c.getString(2),
            content = c.getString(3),
            reasoning = c.getString(4),
            images = imgs,
            webSources = sources,
            calendarEvents = calEvents,
            taskEvents = taskEvents,
            gmailEvents = gmailEvents,
            attachmentNames = atts,
            createdAtMs = c.getLong(8),
            isQueuedOffline = c.getInt(9) == 1,
            isError = c.getInt(10) == 1,
            isBookmarked = c.getInt(11) == 1,
            variants = variants,
            activeVariantIndex = activeVariantIdx.coerceIn(0, (variants.size - 1).coerceAtLeast(0))
        )
    }

    // ==================== FREE-TIER USAGE QUOTAS ====================

    fun getQuotaUsage(scope: String): Pair<Int, Long> {
        val now = System.currentTimeMillis()
        val count = prefs.getInt("quota_count_$scope", 0)
        val resetAt = prefs.getLong("quota_reset_$scope", 0L)
        if (resetAt in 1..now) {
            prefs.edit().putInt("quota_count_$scope", 0).putLong("quota_reset_$scope", 0L).apply()
            return 0 to 0L
        }
        return count to resetAt
    }

    fun canUseFreeQuota(scope: String, limit: Int): Boolean {
        val (used, _) = getQuotaUsage(scope)
        return used < limit
    }

    fun consumeFreeQuota(scope: String, limit: Int, windowMs: Long): Pair<Int, Long> {
        val now = System.currentTimeMillis()
        val (current, currentReset) = getQuotaUsage(scope)
        val next = (current + 1).coerceAtMost(limit)
        val nextReset = if (currentReset > now) currentReset else now + windowMs
        prefs.edit()
            .putInt("quota_count_$scope", next)
            .putLong("quota_reset_$scope", nextReset)
            .apply()
        return next to nextReset
    }

    // ==================== ENGINE PROJECTS ====================

    fun upsertEngineProject(project: EngineProjectItem) {
        val filesJson = JSONArray().apply {
            project.files.forEach { f ->
                put(JSONObject().apply {
                    put("path", f.path)
                    put("content", f.content)
                })
            }
        }.toString()
        val cv = ContentValues().apply {
            put("id", project.id)
            put("title", project.title)
            put("prompt", project.prompt)
            put("active_file", project.activeFile)
            put("files_json", filesJson)
            put("updated_at_ms", project.updatedAtMs)
        }
        writableDatabase.insertWithOnConflict("engine_projects", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listEngineProjects(): List<EngineProjectItem> {
        val out = mutableListOf<EngineProjectItem>()
        readableDatabase.rawQuery(
            "SELECT id, title, prompt, active_file, files_json, updated_at_ms FROM engine_projects ORDER BY updated_at_ms DESC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                val files = mutableListOf<EngineFileItem>()
                runCatching {
                    val arr = JSONArray(c.getString(4))
                    for (i in 0 until arr.length()) {
                        val o = arr.getJSONObject(i)
                        files.add(EngineFileItem(o.optString("path"), o.optString("content")))
                    }
                }
                out.add(
                    EngineProjectItem(
                        id = c.getString(0),
                        title = c.getString(1),
                        prompt = c.getString(2),
                        activeFile = c.getString(3),
                        files = files,
                        updatedAtMs = c.getLong(5)
                    )
                )
            }
        }
        return out
    }

    fun deleteEngineProject(id: String) {
        writableDatabase.delete("engine_projects", "id = ?", arrayOf(id))
    }

    // ==================== OFFLINE OUTBOX ====================

    fun enqueueOutbox(item: OutboxQueuedMessage) {
        val cv = ContentValues().apply {
            put("id", item.id)
            put("chat_id", item.chatId)
            put("message_id", item.messageId)
            put("text", item.text)
            put("model_id", item.modelId)
            put("agent_id", item.agentId)
            put("web_search", if (item.webSearch) 1 else 0)
            put("reasoning", if (item.reasoning) 1 else 0)
            put("image_mode", if (item.imageMode) 1 else 0)
            put("idempotency_key", item.idempotencyKey)
            put("created_at_ms", item.createdAtMs)
        }
        writableDatabase.insertWithOnConflict("outbox", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listOutbox(): List<OutboxQueuedMessage> {
        val out = mutableListOf<OutboxQueuedMessage>()
        readableDatabase.rawQuery(
            "SELECT id, chat_id, message_id, text, model_id, agent_id, web_search, reasoning, image_mode, idempotency_key, created_at_ms FROM outbox ORDER BY created_at_ms ASC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    OutboxQueuedMessage(
                        id = c.getString(0),
                        chatId = c.getString(1),
                        messageId = c.getString(2),
                        text = c.getString(3),
                        modelId = c.getString(4),
                        agentId = c.getString(5),
                        webSearch = c.getInt(6) == 1,
                        reasoning = c.getInt(7) == 1,
                        imageMode = c.getInt(8) == 1,
                        idempotencyKey = c.getString(9),
                        createdAtMs = c.getLong(10)
                    )
                )
            }
        }
        return out
    }

    fun removeOutbox(id: String) {
        writableDatabase.delete("outbox", "id = ?", arrayOf(id))
    }

    // ==================== CACHE FOR LIBRARY & MEMORY ====================

    private fun putCache(key: String, value: String) {
        val cv = ContentValues().apply {
            put("k", key)
            put("v", value)
        }
        writableDatabase.insertWithOnConflict("kv_cache", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun getCache(key: String): String? {
        return runCatching {
            readableDatabase.rawQuery("SELECT v FROM kv_cache WHERE k = ?", arrayOf(key)).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrElse {
            // Oversized legacy cache row (> CursorWindow): drop it instead of crashing on startup.
            runCatching { writableDatabase.delete("kv_cache", "k = ?", arrayOf(key)) }
            null
        }
    }

    fun cacheLibraryFiles(items: List<LibraryFileItem>) {
        val arr = JSONArray()
        // The whole cache is a single SQLite row: keep it far below the 2 MB CursorWindow limit,
        // otherwise reading it back crashes the app (happened after a few generated photos).
        var inlineBudget = 1_200_000
        items.take(150).forEach { item ->
            arr.put(JSONObject().apply {
                put("id", item.id)
                put("name", item.name)
                put("type", item.type)
                put("mimeType", item.mimeType)
                put("sizeBytes", item.sizeBytes)
                put("source", item.source)
                put("chatTitle", item.chatTitle)
                put("updatedAt", item.updatedAt)
                if (item.content != null && item.content.length <= 80_000 && item.content.length <= inlineBudget) {
                    put("content", item.content)
                    inlineBudget -= item.content.length
                }
                if (item.dataUrl != null) {
                    val stored = ImageBlobStore.externalize(item.dataUrl)
                    if (stored.length <= 240_000 && stored.length <= inlineBudget) {
                        put("dataUrl", stored)
                        inlineBudget -= stored.length
                    }
                }
                if (item.downloadUrl != null) put("downloadUrl", item.downloadUrl)
            })
        }
        putCache("library_files", arr.toString())
    }

    fun loadCachedLibraryFiles(): List<LibraryFileItem> {
        val raw = getCache("library_files") ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                LibraryFileItem(
                    id = o.optString("id"),
                    name = o.optString("name"),
                    type = o.optString("type", "doc"),
                    mimeType = o.optString("mimeType", "application/octet-stream"),
                    sizeBytes = o.optLong("sizeBytes", 0L),
                    source = o.optString("source", "library"),
                    chatTitle = o.optString("chatTitle", "Library"),
                    updatedAt = o.optString("updatedAt"),
                    content = o.optString("content").takeIf { it.isNotBlank() },
                    dataUrl = ImageBlobStore.resolve(o.optString("dataUrl")).takeIf { it.isNotBlank() },
                    downloadUrl = o.optString("downloadUrl").takeIf { it.isNotBlank() }
                )
            }
        }.getOrDefault(emptyList())
    }

    fun cacheMemories(items: List<MemoryEntryItem>) {
        val arr = JSONArray()
        items.forEach { m ->
            arr.put(JSONObject().apply {
                put("id", m.id)
                put("content", m.content)
                put("kind", m.kind)
                put("createdAt", m.createdAt)
            })
        }
        putCache("memories", arr.toString())
    }

    fun loadCachedMemories(): List<MemoryEntryItem> {
        val raw = getCache("memories") ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                MemoryEntryItem(
                    id = o.optString("id"),
                    content = o.optString("content"),
                    kind = o.optString("kind", "other"),
                    createdAt = o.optString("createdAt")
                )
            }
        }.getOrDefault(emptyList())
    }
}
