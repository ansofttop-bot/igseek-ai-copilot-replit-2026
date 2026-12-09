package app.igseek.mobile.data.api

import app.igseek.mobile.BuildConfig
import app.igseek.mobile.data.models.AuthSession
import app.igseek.mobile.data.models.ChatMessageItem
import app.igseek.mobile.data.models.ChatThread
import app.igseek.mobile.data.models.EngineFileItem
import app.igseek.mobile.data.models.EngineProjectItem
import app.igseek.mobile.data.local.ImageBlobStore
import app.igseek.mobile.data.models.GeneratedImageItem
import app.igseek.mobile.data.models.MessageVariant
import app.igseek.mobile.data.models.WebSourceItem
import app.igseek.mobile.data.models.LibraryFileItem
import app.igseek.mobile.data.models.MemoryEntryItem
import app.igseek.mobile.data.models.ProjectFolder
import app.igseek.mobile.data.models.SubscriptionInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.format.DateTimeFormatter

enum class ProfileSyncStatus {
    OK,
    NOT_FOUND,
    RATE_LIMITED,
    ERROR
}

data class ProfileFetchResult(
    val status: ProfileSyncStatus,
    val profile: RemoteProfileData? = null,
    val httpCode: Int = 0
)

data class RemoteProfileData(
    val displayName: String? = null,
    val theme: String? = null,
    val accent: String? = null,
    val lang: String? = null,
    val subscription: SubscriptionInfo = SubscriptionInfo()
)

class FirestoreSyncClient(private val client: OkHttpClient) {

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val projectId: String = BuildConfig.FIREBASE_PROJECT_ID.trim()
    private val databaseId: String = BuildConfig.FIREBASE_DATABASE_ID.trim().ifBlank { "(default)" }
    private val apiBaseUrl: String = BuildConfig.DEFAULT_API_BASE_URL.trim().trimEnd('/').ifBlank { "https://i-gdeploy-luan.vercel.app" }

    companion object {
        @Volatile
        private var firestoreQuotaCooldownUntilMs: Long = 0L
        private const val QUOTA_COOLDOWN_MS: Long = 5L * 60_000L

        fun isQuotaCircuitOpen(): Boolean = System.currentTimeMillis() < firestoreQuotaCooldownUntilMs
        fun tripQuotaCircuit() {
            firestoreQuotaCooldownUntilMs = System.currentTimeMillis() + QUOTA_COOLDOWN_MS
        }
    }

    val isConfigured: Boolean
        get() = projectId.isNotBlank() || apiBaseUrl.isNotBlank()

    private fun docsBaseUrl(): String =
        "https://firestore.googleapis.com/v1/projects/$projectId/databases/$databaseId/documents"

    private fun syncApiUrl(): String = "$apiBaseUrl/api/sync"

    private fun canSync(session: AuthSession?): Boolean {
        return isConfigured && session != null && session.isCloudSynced && session.uid.isNotBlank()
    }

    private fun sanitizeDocId(rawId: String): String {
        val cleaned = rawId.replace(Regex("[^a-zA-Z0-9_\\-]"), "_").take(120)
        return cleaned.ifBlank { "doc_${System.currentTimeMillis()}" }
    }

    private fun nowIso(): String = DateTimeFormatter.ISO_INSTANT.format(Instant.now())

    private fun parseIsoToMs(iso: String?, fallback: Long = System.currentTimeMillis()): Long {
        if (iso.isNullOrBlank()) return fallback
        return runCatching { Instant.parse(iso).toEpochMilli() }.getOrDefault(fallback)
    }

    private fun msToIso(ms: Long): String =
        runCatching { DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(ms)) }.getOrElse { nowIso() }

    // ==================== FIRESTORE VALUE HELPERS ====================

    private fun strVal(v: String): JSONObject = JSONObject().put("stringValue", v)
    private fun boolVal(v: Boolean): JSONObject = JSONObject().put("booleanValue", v)
    private fun intVal(v: Long): JSONObject = JSONObject().put("integerValue", v.toString())
    private fun nullVal(): JSONObject = JSONObject().put("nullValue", JSONObject.NULL)

    private fun optStr(fields: JSONObject?, key: String): String? {
        val f = fields?.optJSONObject(key) ?: return null
        return if (f.has("stringValue")) f.optString("stringValue") else null
    }

    private fun optBool(fields: JSONObject?, key: String, default: Boolean = false): Boolean {
        val f = fields?.optJSONObject(key) ?: return default
        return if (f.has("booleanValue")) f.optBoolean("booleanValue", default) else default
    }

    private fun optLong(fields: JSONObject?, key: String, default: Long = 0L): Long {
        val f = fields?.optJSONObject(key) ?: return default
        return when {
            f.has("integerValue") -> f.optString("integerValue").toLongOrNull() ?: default
            f.has("doubleValue") -> f.optDouble("doubleValue", default.toDouble()).toLong()
            else -> default
        }
    }

    private fun extractDocId(docName: String): String = docName.substringAfterLast('/')

    private fun firestoreFieldsToPlainJson(fields: JSONObject): JSONObject {
        val out = JSONObject()
        val keys = fields.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val v = fields.optJSONObject(k) ?: continue
            when {
                v.has("stringValue") -> out.put(k, v.optString("stringValue"))
                v.has("booleanValue") -> out.put(k, v.optBoolean("booleanValue"))
                v.has("integerValue") -> out.put(k, v.optString("integerValue").toLongOrNull() ?: 0L)
                v.has("doubleValue") -> out.put(k, v.optDouble("doubleValue", 0.0))
                v.has("nullValue") -> out.put(k, JSONObject.NULL)
                v.has("mapValue") -> {
                    val subFields = v.optJSONObject("mapValue")?.optJSONObject("fields")
                    if (subFields != null) out.put(k, firestoreFieldsToPlainJson(subFields))
                }
                v.has("arrayValue") -> {
                    val values = v.optJSONObject("arrayValue")?.optJSONArray("values") ?: JSONArray()
                    val arr = JSONArray()
                    for (i in 0 until values.length()) {
                        val elem = values.optJSONObject(i) ?: continue
                        val elemMap = elem.optJSONObject("mapValue")?.optJSONObject("fields")
                        if (elemMap != null) {
                            arr.put(firestoreFieldsToPlainJson(elemMap))
                        } else if (elem.has("stringValue")) {
                            arr.put(elem.optString("stringValue"))
                        }
                    }
                    out.put(k, arr)
                }
            }
        }
        return out
    }

    private fun plainJsonToFirestoreFields(plain: JSONObject): JSONObject {
        val out = JSONObject()
        val keys = plain.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (plain.isNull(k)) {
                out.put(k, nullVal())
                continue
            }
            val raw = plain.opt(k)
            when (raw) {
                is String -> out.put(k, strVal(raw))
                is Boolean -> out.put(k, boolVal(raw))
                is Int -> out.put(k, intVal(raw.toLong()))
                is Long -> out.put(k, intVal(raw))
                is Double -> out.put(k, JSONObject().put("doubleValue", raw))
                is JSONObject -> out.put(k, JSONObject().put("mapValue", JSONObject().put("fields", plainJsonToFirestoreFields(raw))))
                is JSONArray -> {
                    val values = JSONArray()
                    for (i in 0 until raw.length()) {
                        val item = raw.opt(i)
                        if (item is JSONObject) {
                            values.put(JSONObject().put("mapValue", JSONObject().put("fields", plainJsonToFirestoreFields(item))))
                        } else if (item is String) {
                            values.put(strVal(item))
                        }
                    }
                    out.put(k, JSONObject().put("arrayValue", JSONObject().put("values", values)))
                }
            }
        }
        return out
    }

    private fun fetchServerSyncCollection(
        session: AuthSession,
        collectionId: String,
        chatId: String? = null
    ): List<Pair<String, JSONObject>> {
        if (apiBaseUrl.isBlank()) return emptyList()
        val chatParam = if (!chatId.isNullOrBlank()) "&chatId=" + java.net.URLEncoder.encode(chatId, "UTF-8") else ""
        val req = Request.Builder()
            .url("${syncApiUrl()}?collection=$collectionId$chatParam")
            .header("Authorization", "Bearer ${session.idToken}")
            .get()
            .build()
        return runCatching {
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return@use emptyList()
                val obj = JSONObject(res.body?.string().orEmpty())
                val docs = obj.optJSONArray("docs") ?: return@use emptyList()
                val list = mutableListOf<Pair<String, JSONObject>>()
                for (i in 0 until docs.length()) {
                    val docObj = docs.optJSONObject(i) ?: continue
                    val id = docObj.optString("id").takeIf { it.isNotBlank() } ?: continue
                    list.add(id to plainJsonToFirestoreFields(docObj))
                }
                list
            }
        }.getOrDefault(emptyList())
    }

    private fun upsertServerSyncDocument(
        session: AuthSession,
        collectionId: String,
        docId: String,
        fields: JSONObject
    ): Boolean {
        if (apiBaseUrl.isBlank()) return false
        val safeId = sanitizeDocId(docId)
        val plain = firestoreFieldsToPlainJson(fields).put("id", safeId)
        val chatId = plain.optString("chat_id").ifBlank { plain.optString("chatId") }
        val payload = JSONObject().apply {
            put("action", "upsert")
            put("collection", collectionId)
            put("docId", safeId)
            if (chatId.isNotBlank()) put("chatId", chatId)
            put("data", plain)
        }
        val req = Request.Builder()
            .url(syncApiUrl())
            .header("Authorization", "Bearer ${session.idToken}")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
        return runCatching {
            client.newCall(req).execute().use { it.isSuccessful }
        }.getOrDefault(false)
    }

    private fun deleteServerSyncDocument(
        session: AuthSession,
        collectionId: String,
        docId: String
    ): Boolean {
        if (apiBaseUrl.isBlank()) return false
        val safeId = sanitizeDocId(docId)
        val payload = JSONObject().apply {
            put("action", "delete")
            put("collection", collectionId)
            put("docId", safeId)
        }
        val req = Request.Builder()
            .url(syncApiUrl())
            .header("Authorization", "Bearer ${session.idToken}")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
        return runCatching {
            client.newCall(req).execute().use { it.isSuccessful }
        }.getOrDefault(false)
    }

    /** True when the last user-collection query got an authoritative answer from Firestore. */
    @Volatile
    var lastQueryReachedFirestore: Boolean = false
        private set

    private fun runUserCollectionQuery(
        session: AuthSession,
        collectionId: String,
        limit: Int = 100,
        chatId: String? = null
    ): List<Pair<String, JSONObject>> {
        val results = LinkedHashMap<String, JSONObject>()
        lastQueryReachedFirestore = false

        // Always merge documents from /api/sync backup first
        for ((id, fields) in fetchServerSyncCollection(session, collectionId, chatId)) {
            if (chatId.isNullOrBlank() || (optStr(fields, "chat_id") ?: optStr(fields, "chatId")) == chatId) {
                results[id] = fields
            }
        }

        if (isQuotaCircuitOpen() || projectId.isBlank()) {
            return results.entries.map { it.key to it.value }
        }

        var anySucceeded = false
        for (ownerField in listOf("user_id", "userId")) {
            val ownerFilter = JSONObject().put(
                "fieldFilter",
                JSONObject().apply {
                    put("field", JSONObject().put("fieldPath", ownerField))
                    put("op", "EQUAL")
                    put("value", strVal(session.uid))
                }
            )
            // Scope message queries to one chat: an unordered `limit` over *all* user messages
            // returned an arbitrary subset, so many chats opened empty / incomplete in the app.
            val whereClause = if (!chatId.isNullOrBlank()) {
                val chatField = if (ownerField == "user_id") "chat_id" else "chatId"
                JSONObject().put(
                    "compositeFilter",
                    JSONObject().apply {
                        put("op", "AND")
                        put(
                            "filters",
                            JSONArray()
                                .put(ownerFilter)
                                .put(
                                    JSONObject().put(
                                        "fieldFilter",
                                        JSONObject().apply {
                                            put("field", JSONObject().put("fieldPath", chatField))
                                            put("op", "EQUAL")
                                            put("value", strVal(chatId))
                                        }
                                    )
                                )
                        )
                    }
                )
            } else {
                ownerFilter
            }
            val queryBody = JSONObject().put(
                "structuredQuery",
                JSONObject().apply {
                    put("from", JSONArray().put(JSONObject().put("collectionId", collectionId)))
                    put("where", whereClause)
                    put("limit", limit)
                }
            )
            val req = Request.Builder()
                .url("${docsBaseUrl()}:runQuery")
                .header("Authorization", "Bearer ${session.idToken}")
                .post(queryBody.toString().toRequestBody(jsonMedia))
                .build()
            var rateLimited = false
            runCatching {
                client.newCall(req).execute().use { res ->
                    val raw = res.body?.string().orEmpty()
                    if (!res.isSuccessful) {
                        if (res.code == 429) {
                            rateLimited = true
                            tripQuotaCircuit()
                        }
                        return@use
                    }
                    anySucceeded = true
                    lastQueryReachedFirestore = true
                    val arr = JSONArray(raw)
                    for (i in 0 until arr.length()) {
                        val row = arr.optJSONObject(i) ?: continue
                        val doc = row.optJSONObject("document") ?: continue
                        val docName = doc.optString("name")
                        val fields = doc.optJSONObject("fields") ?: continue
                        if (docName.isNotBlank()) {
                            results[extractDocId(docName)] = fields
                        }
                    }
                }
            }
            if (rateLimited) {
                break
            }
            if (ownerField == "user_id" && anySucceeded && results.isNotEmpty()) {
                break
            }
        }
        return results.entries.map { it.key to it.value }
    }

    private fun patchDocument(
        session: AuthSession,
        collectionId: String,
        docId: String,
        fields: JSONObject
    ): Boolean {
        val syncedToServer = upsertServerSyncDocument(session, collectionId, docId, fields)
        if (isQuotaCircuitOpen() || projectId.isBlank()) {
            return syncedToServer
        }
        val safeId = sanitizeDocId(docId)
        val body = JSONObject().put("fields", fields)
        // Without an updateMask a Firestore REST PATCH *replaces* the whole document, wiping every
        // field the app does not know about (web variants/swipes, artifacts, web images, ...).
        val mask = buildString {
            val keys = fields.keys()
            var first = true
            while (keys.hasNext()) {
                val key = keys.next()
                append(if (first) "?" else "&")
                first = false
                append("updateMask.fieldPaths=")
                append(java.net.URLEncoder.encode(key, "UTF-8"))
            }
        }
        val req = Request.Builder()
            .url("${docsBaseUrl()}/$collectionId/$safeId$mask")
            .header("Authorization", "Bearer ${session.idToken}")
            .patch(body.toString().toRequestBody(jsonMedia))
            .build()
        val firestoreOk = runCatching {
            client.newCall(req).execute().use { res ->
                if (res.code == 429) tripQuotaCircuit()
                res.isSuccessful
            }
        }.getOrDefault(false)
        return firestoreOk || syncedToServer
    }

    private fun deleteDocument(
        session: AuthSession,
        collectionId: String,
        docId: String
    ): Boolean {
        val deletedOnServer = deleteServerSyncDocument(session, collectionId, docId)
        if (isQuotaCircuitOpen() || projectId.isBlank()) {
            return deletedOnServer
        }
        val safeId = sanitizeDocId(docId)
        val req = Request.Builder()
            .url("${docsBaseUrl()}/$collectionId/$safeId")
            .header("Authorization", "Bearer ${session.idToken}")
            .delete()
            .build()
        val firestoreOk = runCatching {
            client.newCall(req).execute().use { res ->
                if (res.code == 429) tripQuotaCircuit()
                res.isSuccessful || res.code == 404
            }
        }.getOrDefault(false)
        return firestoreOk || deletedOnServer
    }

    // ==================== PROFILE & SUBSCRIPTION ====================

    private fun parseProfileDocument(fields: JSONObject): RemoteProfileData {
        val plan = optStr(fields, "plan") ?: "free"
        val status = optStr(fields, "subscription_status")
            ?: optStr(fields, "subscriptionStatus")
            ?: plan
        val startedAt = optStr(fields, "subscription_started_at")
            ?: optStr(fields, "subscriptionStartedAt")
        val expiresAt = optStr(fields, "subscription_expires_at")
            ?: optStr(fields, "subscriptionExpiresAt")
        val proof = optStr(fields, "subscription_proof")
            ?: optStr(fields, "subscriptionProof")
        val txnId = optStr(fields, "subscription_txn_id") ?: optStr(fields, "subscriptionTxnId")
        val lifetime = optBool(fields, "pro_lifetime") || optBool(fields, "proLifetime")
        val startedMs = startedAt?.let { parseIsoToMs(it, 0L) } ?: 0L
        val expiresMs = expiresAt?.let { parseIsoToMs(it, 0L) } ?: 0L
        val now = System.currentTimeMillis()
        val daysLeft = if (expiresMs > now) {
            ((expiresMs - now) / 86_400_000L).toInt().coerceAtLeast(1)
        } else if (plan.equals("pro", ignoreCase = true) && expiresMs == 0L) {
            30
        } else 0
        val derivedDurationDays = if (lifetime) {
            36500
        } else if (startedMs > 0L && expiresMs > startedMs) {
            ((expiresMs - startedMs + 43_200_000L) / 86_400_000L).toInt().coerceAtLeast(1)
        } else 30
        val hasValidProof = !proof.isNullOrBlank() && proof.contains('.')
        val hasPlanPro = plan.equals("pro", ignoreCase = true) &&
            (expiresMs > now || (expiresMs == 0L && (status.equals("active", ignoreCase = true) || !txnId.isNullOrBlank())))
        val isPro = lifetime ||
            hasPlanPro ||
            (status.equals("active", ignoreCase = true) && hasValidProof && (expiresMs == 0L || expiresMs > now))

        return RemoteProfileData(
            displayName = optStr(fields, "display_name") ?: optStr(fields, "displayName"),
            theme = optStr(fields, "theme"),
            accent = optStr(fields, "accent"),
            lang = optStr(fields, "lang"),
            subscription = SubscriptionInfo(
                plan = if (isPro) "pro" else "free",
                isPro = isPro,
                status = if (isPro) "active" else status,
                daysLeft = if (lifetime) 9999 else daysLeft,
                expiresAt = expiresAt,
                lastKeyId = txnId ?: if (lifetime) "pro_lifetime" else null,
                durationDays = derivedDurationDays,
                proof = if (isPro) proof else null
            )
        )
    }

    private fun fetchProfileFromServerSync(session: AuthSession): RemoteProfileData? {
        val safeUid = sanitizeDocId(session.uid)
        val docs = fetchServerSyncCollection(session, "profiles")
        val match = docs.firstOrNull { it.first == safeUid } ?: docs.firstOrNull()
        return match?.second?.let { parseProfileDocument(it) }
    }

    suspend fun fetchProfileResult(session: AuthSession): ProfileFetchResult = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext ProfileFetchResult(ProfileSyncStatus.ERROR)
        val safeUid = sanitizeDocId(session.uid)

        if (isQuotaCircuitOpen() || projectId.isBlank()) {
            val serverProfile = fetchProfileFromServerSync(session)
            return@withContext if (serverProfile != null) {
                ProfileFetchResult(ProfileSyncStatus.OK, serverProfile, httpCode = 200)
            } else {
                ProfileFetchResult(ProfileSyncStatus.NOT_FOUND, httpCode = 200)
            }
        }

        val req = Request.Builder()
            .url("${docsBaseUrl()}/profiles/$safeUid")
            .header("Authorization", "Bearer ${session.idToken}")
            .get()
            .build()
        runCatching {
            client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (res.code == 404) {
                    val serverProfile = fetchProfileFromServerSync(session)
                    return@use if (serverProfile != null) {
                        ProfileFetchResult(ProfileSyncStatus.OK, serverProfile, httpCode = 200)
                    } else {
                        ProfileFetchResult(ProfileSyncStatus.NOT_FOUND, httpCode = 404)
                    }
                }
                if (res.code == 429) {
                    tripQuotaCircuit()
                    val serverProfile = fetchProfileFromServerSync(session)
                    return@use if (serverProfile != null) {
                        ProfileFetchResult(ProfileSyncStatus.OK, serverProfile, httpCode = 200)
                    } else {
                        ProfileFetchResult(ProfileSyncStatus.NOT_FOUND, httpCode = 200)
                    }
                }
                if (!res.isSuccessful) {
                    val serverProfile = fetchProfileFromServerSync(session)
                    if (serverProfile != null) {
                        return@use ProfileFetchResult(ProfileSyncStatus.OK, serverProfile, httpCode = 200)
                    }
                    return@use ProfileFetchResult(ProfileSyncStatus.ERROR, httpCode = res.code)
                }
                val obj = JSONObject(raw)
                val fields = obj.optJSONObject("fields")
                    ?: return@use ProfileFetchResult(ProfileSyncStatus.NOT_FOUND, httpCode = 200)
                ProfileFetchResult(ProfileSyncStatus.OK, parseProfileDocument(fields), httpCode = res.code)
            }
        }.getOrElse {
            val serverProfile = fetchProfileFromServerSync(session)
            if (serverProfile != null) {
                ProfileFetchResult(ProfileSyncStatus.OK, serverProfile, httpCode = 200)
            } else {
                ProfileFetchResult(ProfileSyncStatus.ERROR)
            }
        }
    }

    suspend fun fetchProfile(session: AuthSession): RemoteProfileData? = withContext(Dispatchers.IO) {
        val result = fetchProfileResult(session)
        when (result.status) {
            ProfileSyncStatus.OK -> result.profile
            ProfileSyncStatus.NOT_FOUND -> null
            ProfileSyncStatus.RATE_LIMITED -> fetchProfileFromServerSync(session)
            ProfileSyncStatus.ERROR -> null
        }
    }

    suspend fun ensureProfileExists(
        session: AuthSession,
        theme: String,
        accent: String,
        lang: String
    ): RemoteProfileData? = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext null
        val existingRes = fetchProfileResult(session)
        when (existingRes.status) {
            ProfileSyncStatus.OK -> return@withContext existingRes.profile
            ProfileSyncStatus.RATE_LIMITED -> return@withContext existingRes.profile
            ProfileSyncStatus.ERROR -> return@withContext existingRes.profile
            ProfileSyncStatus.NOT_FOUND -> Unit
        }

        val safeUid = sanitizeDocId(session.uid)
        val now = nowIso()
        val resolvedName = session.displayName.take(120).ifBlank {
            session.email.substringBefore("@").take(120).ifBlank { "User" }
        }
        val fields = JSONObject().apply {
            put("id", strVal(session.uid))
            put("email", strVal(session.email))
            put("display_name", strVal(resolvedName))
            put("displayName", strVal(resolvedName))
            put("theme", strVal(theme))
            put("accent", strVal(accent))
            put("lang", strVal(lang))
            put("model", strVal("instinct"))
            put("agent", strVal("universal"))
            put("plan", strVal("free"))
            put("pro_lifetime", boolVal(false))
            put("proLifetime", boolVal(false))
            put("defaults_v2_migrated", boolVal(true))
            put("created_at", strVal(now))
            put("createdAt", strVal(now))
            put("updated_at", strVal(now))
            put("updatedAt", strVal(now))
        }
        upsertServerSyncDocument(session, "profiles", safeUid, fields)
        if (!isQuotaCircuitOpen() && projectId.isNotBlank()) {
            val maskParams = listOf(
                "id", "email", "display_name", "displayName", "theme", "accent", "lang",
                "model", "agent", "plan", "pro_lifetime", "proLifetime", "defaults_v2_migrated",
                "created_at", "createdAt", "updated_at", "updatedAt"
            ).joinToString("&") { "updateMask.fieldPaths=$it" }
            val req = Request.Builder()
                .url("${docsBaseUrl()}/profiles/$safeUid?$maskParams")
                .header("Authorization", "Bearer ${session.idToken}")
                .patch(JSONObject().put("fields", fields).toString().toRequestBody(jsonMedia))
                .build()
            runCatching { client.newCall(req).execute().close() }
        }
        null
    }

    suspend fun saveProfilePrefs(
        session: AuthSession,
        theme: String,
        accent: String,
        lang: String
    ) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val safeUid = sanitizeDocId(session.uid)
        val now = nowIso()
        val resolvedName = session.displayName.take(120).ifBlank {
            session.email.substringBefore("@").take(120).ifBlank { "User" }
        }
        val fields = JSONObject().apply {
            put("id", strVal(session.uid))
            put("email", strVal(session.email))
            put("display_name", strVal(resolvedName))
            put("displayName", strVal(resolvedName))
            put("theme", strVal(theme))
            put("accent", strVal(accent))
            put("lang", strVal(lang))
            put("updated_at", strVal(now))
            put("updatedAt", strVal(now))
        }
        upsertServerSyncDocument(session, "profiles", safeUid, fields)
        if (!isQuotaCircuitOpen() && projectId.isNotBlank()) {
            val maskParams = listOf(
                "id", "email", "display_name", "displayName", "theme", "accent", "lang", "updated_at", "updatedAt"
            ).joinToString("&") { "updateMask.fieldPaths=$it" }
            val req = Request.Builder()
                .url("${docsBaseUrl()}/profiles/$safeUid?$maskParams")
                .header("Authorization", "Bearer ${session.idToken}")
                .patch(JSONObject().put("fields", fields).toString().toRequestBody(jsonMedia))
                .build()
            runCatching {
                client.newCall(req).execute().use { res ->
                    if (res.code == 429) tripQuotaCircuit()
                }
            }
        }
    }

    suspend fun patchProfileSubscription(
        session: AuthSession,
        sub: SubscriptionInfo
    ): Boolean = withContext(Dispatchers.IO) {
        if (!canSync(session) || !sub.isPro || sub.proof.isNullOrBlank()) return@withContext false
        val safeUid = sanitizeDocId(session.uid)
        val now = nowIso()
        val fields = JSONObject().apply {
            put("plan", strVal("pro"))
            put("subscription_status", strVal("active"))
            sub.expiresAt?.let { put("subscription_expires_at", strVal(it)) }
            sub.lastKeyId?.let { put("subscription_txn_id", strVal(it)) }
            put("subscription_pending_txn_id", nullVal())
            put("subscription_proof", strVal(sub.proof))
            put("updated_at", strVal(now))
        }
        val syncedToServer = upsertServerSyncDocument(session, "profiles", safeUid, fields)
        if (isQuotaCircuitOpen() || projectId.isBlank()) {
            return@withContext syncedToServer
        }
        val maskKeys = mutableListOf(
            "plan", "subscription_status", "subscription_pending_txn_id", "subscription_proof", "updated_at"
        )
        if (sub.expiresAt != null) maskKeys.add("subscription_expires_at")
        if (sub.lastKeyId != null) maskKeys.add("subscription_txn_id")
        val maskParams = maskKeys.joinToString("&") { "updateMask.fieldPaths=$it" }
        val req = Request.Builder()
            .url("${docsBaseUrl()}/profiles/$safeUid?$maskParams")
            .header("Authorization", "Bearer ${session.idToken}")
            .patch(JSONObject().put("fields", fields).toString().toRequestBody(jsonMedia))
            .build()
        val firestoreOk = runCatching {
            client.newCall(req).execute().use { res ->
                if (res.code == 429) tripQuotaCircuit()
                res.isSuccessful
            }
        }.getOrDefault(false)
        firestoreOk || syncedToServer
    }

    // ==================== PROJECTS ====================

    suspend fun fetchProjects(session: AuthSession): List<ProjectFolder> = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext emptyList()
        runUserCollectionQuery(session, "projects", 300).mapNotNull { (id, f) ->
            val name = optStr(f, "name")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val updated = optStr(f, "updated_at") ?: optStr(f, "updatedAt")
            ProjectFolder(id = id, name = name, updatedAtMs = parseIsoToMs(updated))
        }.sortedByDescending { it.updatedAtMs }
    }

    suspend fun syncProject(session: AuthSession, project: ProjectFolder) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val iso = msToIso(project.updatedAtMs)
        val fields = JSONObject().apply {
            put("user_id", strVal(session.uid))
            put("userId", strVal(session.uid))
            put("name", strVal(project.name.take(100)))
            put("created_at", strVal(iso))
            put("createdAt", strVal(iso))
            put("updated_at", strVal(iso))
            put("updatedAt", strVal(iso))
        }
        patchDocument(session, "projects", project.id, fields)
    }

    suspend fun deleteProject(session: AuthSession, projectId: String) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        deleteDocument(session, "projects", projectId)
    }

    // ==================== CHATS & MESSAGES ====================

    suspend fun fetchChats(session: AuthSession): List<ChatThread> = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext emptyList()
        runUserCollectionQuery(session, "chats", 1000).map { (id, f) ->
            val title = optStr(f, "title")?.takeIf { it.isNotBlank() } ?: "Новый чат"
            val updated = optStr(f, "updated_at") ?: optStr(f, "updatedAt") ?: optStr(f, "created_at")
            val saved = optBool(f, "is_saved") || optBool(f, "isSaved")
            val projectId = optStr(f, "project_id") ?: optStr(f, "projectId")
            ChatThread(
                id = id,
                title = title,
                updatedAtMs = parseIsoToMs(updated),
                isSaved = saved,
                projectId = projectId?.takeIf { it.isNotBlank() }
            )
        }.sortedByDescending { it.updatedAtMs }
    }

    suspend fun syncChat(session: AuthSession, chat: ChatThread) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val iso = msToIso(chat.updatedAtMs)
        val fields = JSONObject().apply {
            put("user_id", strVal(session.uid))
            put("userId", strVal(session.uid))
            put("title", strVal(chat.title.take(200)))
            put("chat_type", strVal("chat"))
            put("chatType", strVal("chat"))
            put("is_saved", boolVal(chat.isSaved))
            put("isSaved", boolVal(chat.isSaved))
            val projId = chat.projectId
            if (!projId.isNullOrBlank()) {
                put("project_id", strVal(projId))
                put("projectId", strVal(projId))
            } else {
                put("project_id", nullVal())
                put("projectId", nullVal())
            }
            put("updated_at", strVal(iso))
            put("updatedAt", strVal(iso))
            put("created_at", strVal(iso))
            put("createdAt", strVal(iso))
        }
        patchDocument(session, "chats", chat.id, fields)
    }

    suspend fun deleteChat(session: AuthSession, chatId: String) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        deleteDocument(session, "chats", chatId)
    }

    private fun parseRemoteMessage(id: String, f: JSONObject): ChatMessageItem? {
        val msgChatId = optStr(f, "chat_id") ?: optStr(f, "chatId") ?: return null
        val role = optStr(f, "role") ?: "assistant"
        val content = optStr(f, "content") ?: ""
        val reasoning = optStr(f, "reasoning") ?: ""
        val createdAt = optStr(f, "created_at") ?: optStr(f, "createdAt")
        val pos = optLong(f, "position", 0L)
        val imgs = parseFirestoreImages(f.optJSONObject("images"))
        val variants = parseFirestoreVariants(f.optJSONObject("variants"))
        val activeIdx = when {
            f.has("active_variant_index") -> optLong(f, "active_variant_index", -1L)
            f.has("activeVariantIndex") -> optLong(f, "activeVariantIndex", -1L)
            else -> -1L
        }.toInt()
        return ChatMessageItem(
            id = id,
            chatId = msgChatId,
            role = role,
            content = content,
            reasoning = reasoning,
            images = imgs,
            createdAtMs = parseIsoToMs(createdAt, pos),
            variants = variants,
            activeVariantIndex = if (activeIdx >= 0) activeIdx else (variants.size - 1).coerceAtLeast(0)
        )
    }

    suspend fun fetchAllUserMessages(session: AuthSession, limit: Int = 2000): Map<String, List<ChatMessageItem>> = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext emptyMap()
        val all = runUserCollectionQuery(session, "chat_messages", limit)
        all.mapNotNull { (id, f) -> parseRemoteMessage(id, f) }
            .sortedBy { it.createdAtMs }
            .groupBy { it.chatId }
    }

    /**
     * Returns all messages of one chat, or null if neither Firestore nor the backup could be read
     * (so callers can tell "chat is empty" apart from "network failed").
     */
    suspend fun fetchMessagesForChatOrNull(session: AuthSession, chatId: String): List<ChatMessageItem>? = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext null
        val rows = runUserCollectionQuery(session, "chat_messages", 1000, chatId)
        rows.mapNotNull { (id, f) -> parseRemoteMessage(id, f) }
            .filter { it.chatId == chatId }
            .sortedBy { it.createdAtMs }
    }

    /** Like [fetchMessagesForChatOrNull] but also reports whether Firestore (not only the backup) answered. */
    suspend fun fetchMessagesForChatWithAuthority(session: AuthSession, chatId: String): Pair<List<ChatMessageItem>, Boolean>? =
        withContext(Dispatchers.IO) {
            if (!canSync(session)) return@withContext null
            val rows = runUserCollectionQuery(session, "chat_messages", 1000, chatId)
            val authoritative = lastQueryReachedFirestore
            val msgs = rows.mapNotNull { (id, f) -> parseRemoteMessage(id, f) }
                .filter { it.chatId == chatId }
                .sortedBy { it.createdAtMs }
            msgs to authoritative
        }

    suspend fun fetchMessagesForChat(session: AuthSession, chatId: String): List<ChatMessageItem> =
        fetchMessagesForChatOrNull(session, chatId).orEmpty()

    private fun parseFirestoreVariants(field: JSONObject?): List<MessageVariant> {
        val values = field?.optJSONObject("arrayValue")?.optJSONArray("values") ?: return emptyList()
        val out = mutableListOf<MessageVariant>()
        for (i in 0 until values.length()) {
            val mapFields = values.optJSONObject(i)?.optJSONObject("mapValue")?.optJSONObject("fields") ?: continue
            val createdAtMs = when {
                mapFields.has("createdAt") -> optLong(mapFields, "createdAt", 0L).takeIf { it > 0L }
                    ?: optStr(mapFields, "createdAt")?.let { parseIsoToMs(it, 0L) }
                    ?: 0L
                mapFields.has("createdAtMs") -> optLong(mapFields, "createdAtMs", 0L)
                else -> 0L
            }
            val sources = mutableListOf<WebSourceItem>()
            val srcValues = mapFields.optJSONObject("webSources")?.optJSONObject("arrayValue")?.optJSONArray("values")
            if (srcValues != null) {
                for (j in 0 until srcValues.length()) {
                    val sf = srcValues.optJSONObject(j)?.optJSONObject("mapValue")?.optJSONObject("fields") ?: continue
                    sources.add(
                        WebSourceItem(
                            optStr(sf, "title") ?: "",
                            optStr(sf, "url") ?: "",
                            optStr(sf, "snippet") ?: ""
                        )
                    )
                }
            }
            out.add(
                MessageVariant(
                    content = optStr(mapFields, "content") ?: "",
                    reasoning = optStr(mapFields, "reasoning") ?: "",
                    images = parseFirestoreImages(mapFields.optJSONObject("images")),
                    webSources = sources,
                    createdAtMs = if (createdAtMs > 0L) createdAtMs else System.currentTimeMillis()
                )
            )
        }
        return out
    }

    private fun imageForSync(img: GeneratedImageItem, maxChars: Int): String? {
        val url = img.dataUrl
        if (url.isBlank()) return null
        if (url.startsWith("http://") || url.startsWith("https://")) return url
        if (!url.startsWith("data:")) return null
        if (url.length <= maxChars) return url
        // Compress instead of silently dropping the photo (it then never reached the web/other devices).
        val compressed = ImageBlobStore.compressDataUrl(url, 1280, maxChars)
        return compressed.takeIf { it.length <= maxChars }
    }

    private fun parseFirestoreImages(field: JSONObject?): List<GeneratedImageItem> {
        val values = field?.optJSONObject("arrayValue")?.optJSONArray("values") ?: return emptyList()
        val out = mutableListOf<GeneratedImageItem>()
        for (i in 0 until values.length()) {
            val mapFields = values.optJSONObject(i)?.optJSONObject("mapValue")?.optJSONObject("fields") ?: continue
            val dataUrl = optStr(mapFields, "dataUrl") ?: continue
            val title = optStr(mapFields, "title") ?: "IGseek Image"
            val id = optStr(mapFields, "id") ?: "img_$i"
            out.add(GeneratedImageItem(id = id, title = title, dataUrl = dataUrl))
        }
        return out
    }

    suspend fun deleteChatMessage(session: AuthSession, messageId: String) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        deleteDocument(session, "messages", messageId)
    }

    suspend fun syncMessage(session: AuthSession, msg: ChatMessageItem, position: Int) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val iso = msToIso(msg.createdAtMs)
        val fields = JSONObject().apply {
            put("user_id", strVal(session.uid))
            put("userId", strVal(session.uid))
            put("chat_id", strVal(msg.chatId))
            put("chatId", strVal(msg.chatId))
            put("role", strVal(if (msg.role == "user") "user" else "assistant"))
            put("content", strVal(msg.content.take(900_000)))
            if (msg.reasoning.isNotBlank()) {
                put("reasoning", strVal(msg.reasoning.take(400_000)))
            }
            var totalImgChars = 0
            fun imagesArray(images: List<GeneratedImageItem>, budget: Int): JSONArray {
                val imgValues = JSONArray()
                for (img in images.take(6)) {
                    val syncUrl = imageForSync(img, 200_000) ?: continue
                    if (totalImgChars + syncUrl.length > budget) continue
                    totalImgChars += syncUrl.length
                    val mapFields = JSONObject().apply {
                        put("id", strVal(img.id.take(120)))
                        put("title", strVal(img.title.take(200)))
                        put("dataUrl", strVal(syncUrl))
                    }
                    imgValues.put(JSONObject().put("mapValue", JSONObject().put("fields", mapFields)))
                }
                return imgValues
            }
            val mainImgValues = if (msg.images.isNotEmpty()) imagesArray(msg.images, 550_000) else JSONArray()
            if (mainImgValues.length() > 0) {
                put("images", JSONObject().put("arrayValue", JSONObject().put("values", mainImgValues)))
            }
            // Swipes (reply versions) were never uploaded from Android, so they vanished on the web and
            // were lost after the next sync. Upload them (heavy images only for the newest variant).
            if (msg.role != "user" && msg.variants.isNotEmpty()) {
                val variants = msg.variants.takeLast(10)
                val variantValues = JSONArray()
                var textBudget = 600_000
                variants.forEachIndexed { idx, v ->
                    val isLast = idx == variants.lastIndex
                    val vContent = v.content.take(textBudget.coerceAtLeast(0))
                    textBudget -= vContent.length
                    val vFields = JSONObject().apply {
                        put("content", strVal(vContent))
                        if (v.reasoning.isNotBlank()) put("reasoning", strVal(v.reasoning.take(20_000)))
                        put("createdAt", intVal(v.createdAtMs))
                        val sameAsMain = v.images.map { it.id } == msg.images.map { it.id }
                        val finalImgs = when {
                            !isLast || v.images.isEmpty() -> JSONArray()
                            sameAsMain && totalImgChars <= 260_000 -> JSONArray(mainImgValues.toString())
                            sameAsMain -> JSONArray()
                            else -> imagesArray(v.images, 750_000)
                        }
                        if (finalImgs.length() > 0) {
                            put("images", JSONObject().put("arrayValue", JSONObject().put("values", finalImgs)))
                        }
                        if (v.webSources.isNotEmpty()) {
                            val srcValues = JSONArray()
                            v.webSources.take(12).forEach { src ->
                                srcValues.put(
                                    JSONObject().put(
                                        "mapValue",
                                        JSONObject().put(
                                            "fields",
                                            JSONObject().apply {
                                                put("title", strVal(src.title.take(300)))
                                                put("url", strVal(src.url.take(1000)))
                                                put("snippet", strVal(src.snippet.take(600)))
                                            }
                                        )
                                    )
                                )
                            }
                            put("webSources", JSONObject().put("arrayValue", JSONObject().put("values", srcValues)))
                        }
                    }
                    variantValues.put(JSONObject().put("mapValue", JSONObject().put("fields", vFields)))
                }
                put("variants", JSONObject().put("arrayValue", JSONObject().put("values", variantValues)))
                put("active_variant_index", intVal(msg.activeVariantIndex.coerceIn(0, variants.lastIndex).toLong()))
            }
            put("position", intVal(position.toLong()))
            put("created_at", strVal(iso))
            put("createdAt", strVal(iso))
            put("updated_at", strVal(iso))
            put("updatedAt", strVal(iso))
        }
        // Firestore documents are limited to 1 MiB: degrade gracefully instead of failing the write.
        if (fields.toString().length > 980_000) {
            val variantValues = fields.optJSONObject("variants")?.optJSONObject("arrayValue")?.optJSONArray("values")
            if (variantValues != null) {
                for (i in 0 until variantValues.length()) {
                    variantValues.optJSONObject(i)?.optJSONObject("mapValue")?.optJSONObject("fields")?.remove("images")
                }
            }
        }
        if (fields.toString().length > 980_000) {
            fields.remove("variants")
            fields.remove("active_variant_index")
        }
        if (fields.toString().length > 980_000) {
            fields.remove("images")
        }
        patchDocument(session, "chat_messages", msg.id, fields)
    }

    // ==================== MEMORIES ====================

    suspend fun fetchMemories(session: AuthSession): List<MemoryEntryItem> = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext emptyList()
        runUserCollectionQuery(session, "memories", 150).mapNotNull { (id, f) ->
            val content = optStr(f, "content")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            MemoryEntryItem(
                id = id,
                content = content,
                kind = optStr(f, "kind") ?: "other",
                createdAt = optStr(f, "created_at") ?: optStr(f, "createdAt") ?: ""
            )
        }.sortedByDescending { it.createdAt }
    }

    suspend fun syncMemory(session: AuthSession, entry: MemoryEntryItem) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val iso = entry.createdAt.ifBlank { nowIso() }
        val now = nowIso()
        val fields = JSONObject().apply {
            put("user_id", strVal(session.uid))
            put("userId", strVal(session.uid))
            put("content", strVal(entry.content.take(4000)))
            put("kind", strVal(entry.kind.take(50).ifBlank { "other" }))
            put("created_at", strVal(iso))
            put("createdAt", strVal(iso))
            put("updated_at", strVal(now))
            put("updatedAt", strVal(now))
        }
        patchDocument(session, "memories", entry.id, fields)
    }

    suspend fun deleteMemory(session: AuthSession, id: String) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        deleteDocument(session, "memories", id)
    }

    // ==================== LIBRARY FILES ====================

    suspend fun fetchLibraryFiles(session: AuthSession): List<LibraryFileItem> = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext emptyList()
        runUserCollectionQuery(session, "library_files", 120).mapNotNull { (id, f) ->
            val name = optStr(f, "name")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val type = optStr(f, "type") ?: "doc"
            val content = optStr(f, "content")
            val isDataImage = content?.startsWith("data:image/") == true
            LibraryFileItem(
                id = id,
                name = name,
                type = if (isDataImage) "image" else type,
                mimeType = if (isDataImage) "image/jpeg" else "text/plain",
                sizeBytes = content?.length?.toLong() ?: 0L,
                source = optStr(f, "source") ?: "library",
                chatTitle = optStr(f, "taskTitle") ?: "Library",
                updatedAt = optStr(f, "updatedAt") ?: optStr(f, "updated_at") ?: "",
                content = if (isDataImage) null else content,
                dataUrl = if (isDataImage) content else null
            )
        }.sortedByDescending { it.updatedAt }
    }

    suspend fun syncLibraryFile(session: AuthSession, item: LibraryFileItem) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val bodyText = (item.dataUrl ?: item.content ?: "").take(850_000)
        val iso = item.updatedAt.ifBlank { nowIso() }
        val fields = JSONObject().apply {
            put("user_id", strVal(session.uid))
            put("userId", strVal(session.uid))
            put("name", strVal(item.name.take(260)))
            put("type", strVal(item.type.take(50).ifBlank { "doc" }))
            put("content", strVal(bodyText))
            put("source", strVal(item.source.take(40).ifBlank { "library" }))
            put("taskTitle", strVal(item.chatTitle.take(200)))
            put("created_at", strVal(iso))
            put("createdAt", strVal(iso))
            put("updated_at", strVal(iso))
            put("updatedAt", strVal(iso))
        }
        patchDocument(session, "library_files", item.id, fields)
    }

    suspend fun deleteLibraryFile(session: AuthSession, id: String) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        deleteDocument(session, "library_files", id)
    }

    // ==================== ENGINE PROJECTS ====================

    suspend fun fetchEngineProjects(session: AuthSession): List<EngineProjectItem> = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext emptyList()
        runUserCollectionQuery(session, "engine_projects", 50).mapNotNull { (id, f) ->
            val title = optStr(f, "title")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val activeFile = optStr(f, "activeFile") ?: ""
            val updated = optStr(f, "updatedAt") ?: optStr(f, "updated_at")
            val filesMap = f.optJSONObject("files")?.optJSONObject("mapValue")?.optJSONObject("fields")
            val files = mutableListOf<EngineFileItem>()
            if (filesMap != null) {
                val keys = filesMap.keys()
                while (keys.hasNext()) {
                    val path = keys.next()
                    val code = optStr(filesMap, path) ?: ""
                    files.add(EngineFileItem(path = path, content = code))
                }
            }
            EngineProjectItem(
                id = id,
                title = title,
                activeFile = activeFile.ifBlank { files.firstOrNull()?.path.orEmpty() },
                files = files.sortedBy { it.path },
                updatedAtMs = parseIsoToMs(updated)
            )
        }.sortedByDescending { it.updatedAtMs }
    }

    suspend fun syncEngineProject(session: AuthSession, project: EngineProjectItem) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        val iso = msToIso(project.updatedAtMs)
        val fileFields = JSONObject()
        project.files.forEach { file ->
            fileFields.put(file.path, strVal(file.content.take(200_000)))
        }
        val fields = JSONObject().apply {
            put("user_id", strVal(session.uid))
            put("userId", strVal(session.uid))
            put("title", strVal(project.title.take(200)))
            put("activeFile", strVal(project.activeFile.take(260)))
            put("files", JSONObject().put("mapValue", JSONObject().put("fields", fileFields)))
            put("created_at", strVal(iso))
            put("createdAt", strVal(iso))
            put("updated_at", strVal(iso))
            put("updatedAt", strVal(iso))
        }
        patchDocument(session, "engine_projects", project.id, fields)
    }

    suspend fun deleteEngineProject(session: AuthSession, id: String) = withContext(Dispatchers.IO) {
        if (!canSync(session)) return@withContext
        deleteDocument(session, "engine_projects", id)
    }
}
