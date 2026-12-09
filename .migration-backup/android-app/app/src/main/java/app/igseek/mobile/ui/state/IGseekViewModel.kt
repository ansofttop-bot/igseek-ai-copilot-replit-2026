package app.igseek.mobile.ui.state

import android.app.Application
import android.net.Uri
import android.util.Base64
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.igseek.mobile.BuildConfig
import app.igseek.mobile.IGseekApplication
import app.igseek.mobile.data.api.IGseekApiClient
import app.igseek.mobile.data.models.AccentPresetId
import app.igseek.mobile.data.models.AgentRoleId
import app.igseek.mobile.data.models.AiModelId
import app.igseek.mobile.data.models.AuthSession
import app.igseek.mobile.data.models.CalendarEventItem
import app.igseek.mobile.data.models.ChatAttachment
import app.igseek.mobile.data.models.ChatMessageItem
import app.igseek.mobile.data.models.ChatThread
import app.igseek.mobile.data.models.CloudSyncStatus
import app.igseek.mobile.data.models.EngineProjectItem
import app.igseek.mobile.data.models.FlowTaskState
import app.igseek.mobile.data.models.GeneratedImageItem
import app.igseek.mobile.data.models.GmailEventItem
import app.igseek.mobile.data.models.IGseekTab
import app.igseek.mobile.data.models.LibraryFileItem
import app.igseek.mobile.data.models.MemoryEntryItem
import app.igseek.mobile.data.models.MessageVariant
import app.igseek.mobile.data.models.MobileLayoutPrefs
import app.igseek.mobile.data.models.OutboxQueuedMessage
import app.igseek.mobile.data.models.ProjectFolder
import app.igseek.mobile.data.models.PushNotificationEvent
import app.igseek.mobile.data.models.SharedIncomingPayload
import app.igseek.mobile.data.models.SubscriptionInfo
import app.igseek.mobile.data.models.TaskEventItem
import app.igseek.mobile.notifications.IGseekNotificationManager
import app.igseek.mobile.widget.IGseekQuickWidget
import app.igseek.mobile.data.local.ImageBlobStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.UUID

data class IGseekUiState(
    val session: AuthSession? = null,
    val isAuthLoading: Boolean = false,
    val isGoogleAuthLoading: Boolean = false,
    val authError: String? = null,
    val needsAccentOnboarding: Boolean = false,
    val showProSheet: Boolean = false,
    val isOnline: Boolean = true,
    val cloudSyncStatus: CloudSyncStatus = CloudSyncStatus.IDLE,
    val cloudSyncError: String? = null,
    val layoutPrefs: MobileLayoutPrefs = MobileLayoutPrefs(),
    val serverBaseUrl: String = "",
    val activeTab: IGseekTab = IGseekTab.CHAT,
    val projects: List<ProjectFolder> = emptyList(),
    val activeProjectId: String? = null,
    val chats: List<ChatThread> = emptyList(),
    val activeChatId: String = "",
    val messages: List<ChatMessageItem> = emptyList(),
    val bookmarkedMessages: List<ChatMessageItem> = emptyList(),
    val draftInput: String = "",
    val pendingAttachments: List<ChatAttachment> = emptyList(),
    val selectedModel: AiModelId = AiModelId.INSTINCT,
    val selectedAgent: AgentRoleId = AgentRoleId.UNIVERSAL,
    val webSearchEnabled: Boolean = false,
    val reasoningEnabled: Boolean = false,
    val councilModeEnabled: Boolean = false,
    val isEnhancingPrompt: Boolean = false,
    val imageModeEnabled: Boolean = false,
    val isStreaming: Boolean = false,
    val pendingImage: PendingImageState? = null,
    val outboxCount: Int = 0,
    val flowTask: FlowTaskState = FlowTaskState(),
    val libraryFiles: List<LibraryFileItem> = emptyList(),
    val isLibraryLoading: Boolean = false,
    val memories: List<MemoryEntryItem> = emptyList(),
    val isMemoriesLoading: Boolean = false,
    val engineProjects: List<EngineProjectItem> = emptyList(),
    val activeEngineProjectId: String? = null,
    val isEngineGenerating: Boolean = false,
    val engineError: String? = null,
    val subscription: SubscriptionInfo = SubscriptionInfo(),
    val isSyncingSubscription: Boolean = false,
    val isRedeemingKey: Boolean = false,
    val keyRedeemError: String? = null,
    val toastMessage: String? = null
)

data class PendingImageState(
    val messageId: String,
    val title: String,
    val prompt: String
)

class IGseekViewModel(application: Application) : AndroidViewModel(application) {

    companion object {
        const val FREE_IMAGE_LIMIT = 5
        const val FREE_FLOW_LIMIT = 4
        const val FREE_ENGINE_LIMIT = 4
        const val FREE_MEMORY_LIMIT = 12
        const val IMAGE_QUOTA_WINDOW_MS = 24L * 60L * 60L * 1000L
        const val WORK_QUOTA_WINDOW_MS = 12L * 60L * 60L * 1000L
    }

    private val app = application as IGseekApplication
    private val store = app.localStore
    private val authApi = app.authApi
    private val firestore = app.firestoreSync
    private val api = app.apiClient
    private val network = app.networkMonitor

    private val _state = MutableStateFlow(IGseekUiState())
    val state: StateFlow<IGseekUiState> = _state.asStateFlow()

    private var activeStreamJob: Job? = null
    private var activeStreamingMessage: ChatMessageItem? = null

    init {
        bootstrap()
        observeNetwork()
    }

    private fun newSafeId(prefix: String): String =
        "${prefix}_${UUID.randomUUID().toString().replace("-", "").take(14)}"

    private fun nowIso(): String = DateTimeFormatter.ISO_INSTANT.format(Instant.now())

    private fun defaultChatTitle(lang: String = _state.value.layoutPrefs.language): String =
        if (lang == "en") "New chat" else "Новый чат"

    private fun isPlaceholderChatTitle(title: String): Boolean =
        title == "New chat" || title == "Новый чат"

    private fun bootstrap() {
        IGseekNotificationManager.ensureChannels(app)
        val layout = store.loadLayoutPrefs()
        val session = store.loadSession()
        val projects = store.listProjects()
        var chats = store.listChats()
        if (chats.isEmpty()) {
            val initial = ChatThread(
                id = newSafeId("chat"),
                title = defaultChatTitle(layout.language),
                updatedAtMs = System.currentTimeMillis()
            )
            store.upsertChat(initial)
            chats = listOf(initial)
        }
        val activeChatId = chats.first().id
        val messages = store.listMessages(activeChatId)
        val bookmarked = store.listBookmarkedMessages()
        val cachedLibrary = store.loadCachedLibraryFiles()
        val cachedMemories = store.loadCachedMemories()
        val engineProjects = store.listEngineProjects()
        val outbox = store.listOutbox()
        val cachedSub = session?.let { store.loadSubscription(it.uid) } ?: SubscriptionInfo()

        _state.update {
            it.copy(
                session = session,
                layoutPrefs = layout,
                serverBaseUrl = store.getServerBaseUrl(),
                isOnline = network.isOnline.value,
                cloudSyncStatus = when {
                    session == null -> CloudSyncStatus.IDLE
                    !session.isCloudSynced -> CloudSyncStatus.LOCAL_ONLY
                    !network.isOnline.value -> CloudSyncStatus.OFFLINE
                    else -> CloudSyncStatus.IDLE
                },
                projects = projects,
                chats = chats,
                activeChatId = activeChatId,
                messages = messages,
                bookmarkedMessages = bookmarked,
                libraryFiles = cachedLibrary,
                memories = cachedMemories,
                engineProjects = engineProjects,
                activeEngineProjectId = engineProjects.firstOrNull()?.id,
                outboxCount = outbox.size,
                subscription = cachedSub
            )
        }

        if (session != null && session.isCloudSynced && network.isOnline.value) {
            syncAllFromCloud()
        }
    }

    private fun observeNetwork() {
        viewModelScope.launch {
            network.isOnline.collect { online ->
                _state.update { st ->
                    st.copy(
                        isOnline = online,
                        cloudSyncStatus = if (!online && st.session != null && st.session.isCloudSynced) {
                            CloudSyncStatus.OFFLINE
                        } else st.cloudSyncStatus
                    )
                }
                if (online) {
                    flushOfflineOutbox()
                    val s = _state.value.session
                    if (s != null && s.isCloudSynced) syncAllFromCloudIfStale(600_000L)
                }
            }
        }
    }

    private suspend fun getFreshSession(forceRefresh: Boolean = false): AuthSession? {
        val current = _state.value.session ?: return null
        if (!current.isCloudSynced) return current
        val refreshed = runCatching { authApi.refreshSession(current, force = forceRefresh) }.getOrDefault(current)
        if (refreshed != current) {
            store.saveSession(refreshed)
            _state.update { it.copy(session = refreshed) }
        }
        return refreshed
    }

    private fun prepareLocalStoreForSession(session: AuthSession) {
        val prevUid = store.getLastSyncedUid()
        if (!prevUid.isNullOrBlank() && prevUid != session.uid) {
            store.clearAllUserData()
        } else if (prevUid.isNullOrBlank()) {
            // Wipe any anonymous pre-login placeholder rows before pulling real cloud account data
            val localChats = store.listChats()
            val hasOnlyEmptyPlaceholder = localChats.all { isPlaceholderChatTitle(it.title) && store.listMessages(it.id).isEmpty() }
            if (hasOnlyEmptyPlaceholder) {
                store.clearAllUserData()
            }
        }
        store.setLastSyncedUid(session.uid)
        store.saveSession(session)
    }

    // ==================== CLOUD FIRESTORE SYNC ====================

    private var lastCloudSyncAtMs: Long = 0L
    private var cloudRateLimitUntilMs: Long = 0L
    private var lastSubSyncAtMs: Long = 0L

    fun refreshSubscriptionIfStale() {
        val now = System.currentTimeMillis()
        val session = _state.value.session ?: return
        if (!session.isCloudSynced || !_state.value.isOnline) return
        if (_state.value.isSyncingSubscription) return
        val minInterval = if (_state.value.subscription.isPro) 120_000L else 15_000L
        if (now - lastSubSyncAtMs < minInterval) return
        refreshSubscription(showFeedback = false)
    }

    fun syncAllFromCloudIfStale(minIntervalMs: Long = 600_000L) {
        val now = System.currentTimeMillis()
        val session = _state.value.session ?: return
        if (!session.isCloudSynced || !_state.value.isOnline) return
        if (_state.value.cloudSyncStatus == CloudSyncStatus.SYNCING) return
        if (now < cloudRateLimitUntilMs) return
        if (now - lastCloudSyncAtMs < minIntervalMs) return
        syncAllFromCloud()
    }

    fun syncAllFromCloud() {
        viewModelScope.launch {
            var session = getFreshSession() ?: return@launch
            if (!session.isCloudSynced) {
                _state.update { it.copy(cloudSyncStatus = CloudSyncStatus.LOCAL_ONLY, cloudSyncError = null) }
                return@launch
            }
            if (!_state.value.isOnline) {
                _state.update { it.copy(cloudSyncStatus = CloudSyncStatus.OFFLINE, cloudSyncError = null) }
                return@launch
            }
            _state.update { it.copy(cloudSyncStatus = CloudSyncStatus.SYNCING, cloudSyncError = null) }

            // Always sync subscription state directly from backend even if Firestore collections hit 429
            var subRes = api.getSubscriptionDetailed(session)
            if (subRes.unauthorized) {
                val refreshed = getFreshSession(forceRefresh = true)
                if (refreshed != null) {
                    session = refreshed
                    subRes = api.getSubscriptionDetailed(session)
                }
            }
            val apiSubInitial = subRes.subscription
            if (apiSubInitial != null) {
                lastSubSyncAtMs = System.currentTimeMillis()
                store.saveSubscription(session.uid, apiSubInitial)
                _state.update { st ->
                    if (apiSubInitial.isPro || !st.subscription.isPro) st.copy(subscription = apiSubInitial) else st
                }
            }

            val firstAttempt = runCatching { performCloudSync(session) }
            val finalAttempt = if (firstAttempt.isFailure &&
                (firstAttempt.exceptionOrNull()?.message?.contains("401") == true)
            ) {
                val refreshed = getFreshSession(forceRefresh = true) ?: session
                session = refreshed
                runCatching { performCloudSync(session) }
            } else {
                firstAttempt
            }

            finalAttempt.onFailure { err ->
                val rawMsg = err.message.orEmpty()
                val isRateLimit = rawMsg.contains("429")
                if (isRateLimit) {
                    cloudRateLimitUntilMs = System.currentTimeMillis() + 5L * 60L * 1000L
                    lastCloudSyncAtMs = System.currentTimeMillis()
                }
                val fallbackSub = apiSubInitial ?: run {
                    val retryRes = api.getSubscriptionDetailed(session)
                    if (retryRes.unauthorized) {
                        val refreshed = getFreshSession(forceRefresh = true)
                        if (refreshed != null) {
                            session = refreshed
                            api.getSubscriptionDetailed(session).subscription
                        } else null
                    } else retryRes.subscription
                }
                if (fallbackSub != null) {
                    lastSubSyncAtMs = System.currentTimeMillis()
                    store.saveSubscription(session.uid, fallbackSub)
                }
                val friendlyErr = if (isRateLimit) {
                    if (_state.value.layoutPrefs.language == "en") {
                        "Cloud quota paused (429). Local data & Pro stay active."
                    } else {
                        "Пауза облака (лимит запросов 429). Данные и Pro сохранены."
                    }
                } else {
                    rawMsg.take(180).ifBlank { "Не удалось синхронизироваться с облаком" }
                }
                _state.update { st ->
                    val nextSub = when {
                        fallbackSub != null && (fallbackSub.isPro || !st.subscription.isPro) -> fallbackSub
                        else -> st.subscription
                    }
                    st.copy(
                        cloudSyncStatus = CloudSyncStatus.ERROR,
                        cloudSyncError = friendlyErr,
                        subscription = nextSub
                    )
                }
            }
        }
    }

    private suspend fun performCloudSync(session: AuthSession) {
        val lp = _state.value.layoutPrefs
        val remoteProfile = firestore.ensureProfileExists(
            session,
            if (lp.darkTheme) "dark" else "light",
            lp.accent.id,
            lp.language
        )

        val remoteProjects = firestore.fetchProjects(session)
        val remoteChats = firestore.fetchChats(session)
        val remoteMemories = firestore.fetchMemories(session)
        val remoteLibrary = firestore.fetchLibraryFiles(session)
        val remoteEngine = firestore.fetchEngineProjects(session)

        val remoteProjectIds = remoteProjects.map { it.id }.toSet()
        val remoteChatIds = remoteChats.map { it.id }.toSet()
        val remoteMemoryIds = remoteMemories.map { it.id }.toSet()
        val remoteLibraryIds = remoteLibrary.map { it.id }.toSet()
        val remoteEngineIds = remoteEngine.map { it.id }.toSet()

        // Push any local-only items belonging to THIS account up to Firestore (bi-directional sync)
        store.listProjects().filter { it.id !in remoteProjectIds }.forEach { proj ->
            runCatching { firestore.syncProject(session, proj) }
        }

        val localChatsBefore = store.listChats()
        localChatsBefore.filter { it.id !in remoteChatIds }.forEach { chat ->
            val localMsgs = store.listMessages(chat.id)
            if (localMsgs.isNotEmpty() || chat.title != "Новый чат") {
                runCatching { firestore.syncChat(session, chat) }
                localMsgs.forEachIndexed { idx, msg ->
                    if (!msg.isError) {
                        runCatching { firestore.syncMessage(session, msg, idx + 1) }
                    }
                }
            } else if (remoteChats.isNotEmpty()) {
                // Remove empty default placeholder chat when real cloud chats exist
                store.deleteChat(chat.id)
            }
        }

        _state.value.memories.filter { it.id !in remoteMemoryIds }.forEach { mem ->
            runCatching { firestore.syncMemory(session, mem) }
        }
        _state.value.libraryFiles.filter { it.id !in remoteLibraryIds }.forEach { item ->
            runCatching { firestore.syncLibraryFile(session, item) }
        }
        store.listEngineProjects().filter { it.id !in remoteEngineIds }.forEach { eng ->
            runCatching { firestore.syncEngineProject(session, eng) }
        }

        // Merge Projects
        remoteProjects.forEach { store.upsertProject(it) }
        val mergedProjects = store.listProjects()

        // Merge Chats
        remoteChats.forEach { store.upsertChat(it) }
        var mergedChats = store.listChats()
        if (mergedChats.isEmpty()) {
            val fresh = ChatThread(newSafeId("chat"), "Новый чат", System.currentTimeMillis())
            store.upsertChat(fresh)
            mergedChats = listOf(fresh)
        }

        // Merge Memories
        val mergedMemories = (remoteMemories + _state.value.memories)
            .distinctBy { it.id }
            .sortedByDescending { it.createdAt }
        store.cacheMemories(mergedMemories)

        // Merge Library
        val mergedLibrary = (remoteLibrary + _state.value.libraryFiles)
            .distinctBy { it.id }
            .sortedByDescending { it.updatedAt }
        store.cacheLibraryFiles(mergedLibrary)

        // Merge Engine Projects
        remoteEngine.forEach { store.upsertEngineProject(it) }
        val mergedEngine = store.listEngineProjects()

        val cachedSub = store.loadSubscription(session.uid)
        val currentOrCachedSub = if (_state.value.subscription.isPro) {
            _state.value.subscription
        } else {
            cachedSub ?: _state.value.subscription
        }
        val profileSub = remoteProfile?.subscription
        val sub = when {
            profileSub?.isPro == true && !profileSub.proof.isNullOrBlank() -> profileSub
            else -> {
                val serverSub = runCatching { api.getSubscription(session) }.getOrNull()
                when {
                    serverSub?.isPro == true -> serverSub
                    profileSub?.isPro == true -> profileSub
                    serverSub != null -> serverSub
                    else -> currentOrCachedSub
                }
            }
        }
        lastSubSyncAtMs = System.currentTimeMillis()
        store.saveSubscription(session.uid, sub)

        var updatedLayout = _state.value.layoutPrefs
        if (remoteProfile != null) {
            val remoteAccent = remoteProfile.accent?.let { AccentPresetId.fromId(it) }
            val remoteDark = remoteProfile.theme?.let { it != "light" }
            val remoteLang = remoteProfile.lang?.takeIf { it == "ru" || it == "en" }
            updatedLayout = updatedLayout.copy(
                accent = remoteAccent ?: updatedLayout.accent,
                darkTheme = remoteDark ?: updatedLayout.darkTheme,
                language = remoteLang ?: updatedLayout.language
            )
            store.saveLayoutPrefs(updatedLayout)
        }

        // Prefer most recently updated remote chat if current active chat is empty placeholder
        val currentActiveId = _state.value.activeChatId
        val currentLocalMsgs = if (currentActiveId.isNotBlank()) store.listMessages(currentActiveId) else emptyList()
        val activeId = if (currentActiveId.isNotBlank() && mergedChats.any { it.id == currentActiveId } && (currentLocalMsgs.isNotEmpty() || remoteChats.isEmpty())) {
            currentActiveId
        } else {
            mergedChats.first().id
        }

        // Fetch messages once for all chats only if cloud or local non-empty chats exist
        val hasLocalMsgs = localChatsBefore.any { store.listMessages(it.id).isNotEmpty() }
        if (remoteChats.isNotEmpty() || hasLocalMsgs) {
            val chatIdsToSync = (listOf(activeId) + remoteChats.take(5).map { it.id }).distinct()
            for (cid in chatIdsToSync) {
                val (remoteMsgs, authoritative) = runCatching {
                    firestore.fetchMessagesForChatWithAuthority(session, cid)
                }.getOrNull() ?: continue
                runCatching { reconcileChatMessages(session, cid, remoteMsgs, authoritative) }
            }
        }
        val activeMessages = store.listMessages(activeId)

        lastCloudSyncAtMs = System.currentTimeMillis()
        cloudRateLimitUntilMs = 0L
        _state.update { st ->
            st.copy(
                cloudSyncStatus = CloudSyncStatus.SYNCED,
                cloudSyncError = null,
                layoutPrefs = updatedLayout,
                projects = mergedProjects,
                chats = mergedChats,
                activeChatId = activeId,
                messages = activeMessages,
                memories = mergedMemories,
                libraryFiles = mergedLibrary,
                engineProjects = mergedEngine,
                activeEngineProjectId = st.activeEngineProjectId ?: mergedEngine.firstOrNull()?.id,
                subscription = sub
            )
        }
    }

    // ==================== AUTH ====================

    fun clearAuthError() {
        if (_state.value.authError != null) {
            _state.update { it.copy(authError = null) }
        }
    }

    fun getAuthBridgeBaseUrl(): String {
        val configured = store.getServerBaseUrl().trim().trimEnd('/')
        if (configured.startsWith("https://") || configured.startsWith("http://")) {
            return configured
        }
        return BuildConfig.DEFAULT_AUTH_BRIDGE_URL.trim().trimEnd('/')
    }

    fun createAndStoreOAuthState(): String {
        val state = UUID.randomUUID().toString().replace("-", "")
        store.savePendingOAuthState(state)
        return state
    }

    fun verifyAndConsumeOAuthState(incoming: String?): Boolean {
        val expected = store.consumePendingOAuthState()
        if (expected.isNullOrBlank()) return true
        return !incoming.isNullOrBlank() && expected == incoming
    }

    private fun isValidEmail(raw: String): Boolean {
        val clean = raw.trim()
        val at = clean.indexOf('@')
        val dot = clean.lastIndexOf('.')
        return clean.length >= 5 && at > 0 && dot > at + 1 && dot < clean.length - 1 && !clean.contains(' ')
    }

    fun signIn(email: String, password: String) {
        val cleanEmail = email.trim()
        if (!isValidEmail(cleanEmail)) {
            _state.update { it.copy(authError = "Введите корректный адрес email") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isAuthLoading = true, authError = null) }
            runCatching {
                authApi.signInWithEmail(cleanEmail, password)
            }.onSuccess { session ->
                prepareLocalStoreForSession(session)
                _state.update {
                    it.copy(
                        session = session,
                        isAuthLoading = false,
                        authError = null,
                        needsAccentOnboarding = false,
                        cloudSyncStatus = CloudSyncStatus.SYNCING,
                        cloudSyncError = null,
                        subscription = store.loadSubscription(session.uid) ?: SubscriptionInfo()
                    )
                }
                syncAllFromCloud()
            }.onFailure { err ->
                _state.update { it.copy(isAuthLoading = false, authError = err.message ?: "Ошибка входа") }
            }
        }
    }

    fun signUp(email: String, password: String, displayName: String) {
        val cleanEmail = email.trim()
        val cleanName = displayName.trim()
        if (!isValidEmail(cleanEmail)) {
            _state.update { it.copy(authError = "Введите корректный адрес email") }
            return
        }
        if (password.length < 6) {
            _state.update { it.copy(authError = "Пароль должен содержать минимум 6 символов") }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isAuthLoading = true, authError = null) }
            runCatching {
                authApi.signUpWithEmail(cleanEmail, password, cleanName)
            }.onSuccess { session ->
                prepareLocalStoreForSession(session)
                _state.update {
                    it.copy(
                        session = session,
                        isAuthLoading = false,
                        authError = null,
                        needsAccentOnboarding = true,
                        cloudSyncStatus = CloudSyncStatus.SYNCING,
                        cloudSyncError = null,
                        subscription = store.loadSubscription(session.uid) ?: SubscriptionInfo()
                    )
                }
                syncAllFromCloud()
            }.onFailure { err ->
                _state.update { it.copy(isAuthLoading = false, authError = err.message ?: "Ошибка регистрации") }
            }
        }
    }

    fun completeAccentOnboarding(accent: AccentPresetId) {
        updateLayoutPrefs { it.copy(accent = accent) }
        _state.update { it.copy(needsAccentOnboarding = false) }
    }

    fun setGoogleAuthLoading(loading: Boolean) {
        _state.update { it.copy(isGoogleAuthLoading = loading, authError = if (loading) null else it.authError) }
    }

    fun onGoogleAuthError(message: String) {
        _state.update { it.copy(isGoogleAuthLoading = false, isAuthLoading = false, authError = message) }
    }

    private fun generateRandomAlnum(length: Int = 24): String {
        val alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
        val random = SecureRandom()
        return buildString(length) {
            repeat(length) { append(alphabet[random.nextInt(alphabet.length)]) }
        }
    }

    private fun sha256Hex(input: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    fun buildDirectGoogleAuthUrl(): Uri? {
        val apiKey = BuildConfig.FIREBASE_WEB_API_KEY.trim()
        val appId = BuildConfig.FIREBASE_APP_ID.trim()
        val authDomain = BuildConfig.FIREBASE_AUTH_DOMAIN.trim()
            .ifBlank { "${BuildConfig.FIREBASE_PROJECT_ID.trim()}.firebaseapp.com" }
        if (apiKey.isBlank() || appId.isBlank() || authDomain.isBlank()) {
            val isEn = _state.value.layoutPrefs.language == "en"
            onGoogleAuthError(
                if (isEn) "IGseek sign-in configuration is missing"
                else "Конфигурация входа IGseek не найдена в сборке"
            )
            return null
        }

        val rawSessionId = generateRandomAlnum(24)
        val hashedSessionId = sha256Hex(rawSessionId)
        val eventId = generateRandomAlnum(24)
        store.savePendingOAuthSessionId(rawSessionId)
        store.savePendingOAuthState(eventId)
        _state.update { it.copy(isGoogleAuthLoading = true, authError = null) }

        return Uri.parse("https://$authDomain/__/auth/handler")
            .buildUpon()
            .appendQueryParameter("apiKey", apiKey)
            .appendQueryParameter("appName", "[DEFAULT]")
            .appendQueryParameter("authType", "signInViaRedirect")
            .appendQueryParameter("providerId", "google.com")
            .appendQueryParameter("ibi", BuildConfig.APPLICATION_ID)
            .appendQueryParameter("appId", appId)
            .appendQueryParameter("sessionId", hashedSessionId)
            .appendQueryParameter("eventId", eventId)
            .appendQueryParameter("customParameters", """{"prompt":"select_account"}""")
            .build()
    }

    fun completeFirebaseOAuthCallback(callbackLink: String, incomingEventId: String?) {
        val expectedEventId = store.consumePendingOAuthState()
        val rawSessionId = store.consumePendingOAuthSessionId()
        if (!expectedEventId.isNullOrBlank() && !incomingEventId.isNullOrBlank() && expectedEventId != incomingEventId) {
            onGoogleAuthError("Ошибка проверки состояния авторизации. Попробуйте ещё раз.")
            return
        }
        if (callbackLink.isBlank() || rawSessionId.isNullOrBlank()) {
            onGoogleAuthError("Сессия входа через Google истекла. Попробуйте ещё раз.")
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(isGoogleAuthLoading = true, authError = null) }
            runCatching {
                authApi.signInWithGoogleCallbackUri(callbackLink, rawSessionId)
            }.onSuccess { session ->
                completeGoogleSession(session)
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        isGoogleAuthLoading = false,
                        authError = err.message ?: "Не удалось завершить вход через Google"
                    )
                }
            }
        }
    }

    fun signInWithFirebaseBridge(
        uid: String,
        email: String,
        displayName: String,
        idToken: String,
        refreshToken: String
    ) {
        if (uid.isBlank() || idToken.isBlank()) {
            onGoogleAuthError("Не удалось завершить вход через Google. Попробуйте ещё раз.")
            return
        }
        val session = AuthSession(
            uid = uid,
            email = email,
            displayName = displayName.ifBlank { email.substringBefore("@").ifBlank { "User" } },
            idToken = idToken,
            refreshToken = refreshToken,
            expiresAtMs = System.currentTimeMillis() + 3500_000L,
            isGuest = false
        )
        completeGoogleSession(session)
    }

    fun signInWithGoogleIdToken(googleIdToken: String) {
        viewModelScope.launch {
            _state.update { it.copy(isGoogleAuthLoading = true, authError = null) }
            runCatching {
                authApi.signInWithGoogleIdToken(googleIdToken)
            }.onSuccess { session ->
                completeGoogleSession(session)
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        isGoogleAuthLoading = false,
                        authError = err.message ?: "Не удалось войти через Google"
                    )
                }
            }
        }
    }

    fun signInWithGoogleAccessToken(accessToken: String) {
        viewModelScope.launch {
            _state.update { it.copy(isGoogleAuthLoading = true, authError = null) }
            runCatching {
                authApi.signInWithGoogleAccessToken(accessToken)
            }.onSuccess { session ->
                completeGoogleSession(session)
            }.onFailure { err ->
                _state.update {
                    it.copy(
                        isGoogleAuthLoading = false,
                        authError = err.message ?: "Не удалось войти через Google"
                    )
                }
            }
        }
    }

    private fun completeGoogleSession(session: AuthSession) {
        prepareLocalStoreForSession(session)
        _state.update {
            it.copy(
                session = session,
                isGoogleAuthLoading = false,
                isAuthLoading = false,
                authError = null,
                needsAccentOnboarding = false,
                cloudSyncStatus = CloudSyncStatus.SYNCING,
                cloudSyncError = null,
                subscription = store.loadSubscription(session.uid) ?: it.subscription
            )
        }
        if (session.isCloudSynced) {
            syncAllFromCloud()
        }
    }

    fun continueAsGuest() {
        val guest = AuthSession(
            uid = "local_guest",
            email = "guest@igseek.local",
            displayName = "Гость",
            idToken = "",
            refreshToken = "",
            expiresAtMs = Long.MAX_VALUE,
            isGuest = true
        )
        store.saveSession(guest)
        _state.update {
            it.copy(
                session = guest,
                authError = null,
                needsAccentOnboarding = false,
                cloudSyncStatus = CloudSyncStatus.LOCAL_ONLY,
                cloudSyncError = null
            )
        }
    }

    fun sendPasswordReset(email: String) {
        viewModelScope.launch {
            runCatching { authApi.sendPasswordReset(email.trim()) }
                .onSuccess { showToast("Письмо для сброса пароля отправлено на $email") }
                .onFailure { err -> showToast(err.message ?: "Ошибка отправки письма") }
        }
    }

    fun signOut() {
        store.clearSession()
        store.clearAllUserData()
        val fresh = ChatThread(newSafeId("chat"), "Новый чат", System.currentTimeMillis())
        store.upsertChat(fresh)
        lastCloudSyncAtMs = 0L
        _state.update {
            it.copy(
                session = null,
                needsAccentOnboarding = false,
                cloudSyncStatus = CloudSyncStatus.IDLE,
                cloudSyncError = null,
                projects = emptyList(),
                activeProjectId = null,
                chats = listOf(fresh),
                activeChatId = fresh.id,
                messages = emptyList(),
                bookmarkedMessages = emptyList(),
                libraryFiles = emptyList(),
                memories = emptyList(),
                engineProjects = emptyList(),
                activeEngineProjectId = null,
                outboxCount = 0,
                subscription = SubscriptionInfo()
            )
        }
    }

    // ==================== NAVIGATION & LAYOUT ====================

    fun selectTab(tab: IGseekTab) {
        _state.update { it.copy(activeTab = tab) }
        if (tab == IGseekTab.LIBRARY && _state.value.libraryFiles.isEmpty()) refreshLibrary()
        if (tab == IGseekTab.MEMORY && _state.value.memories.isEmpty()) refreshMemories()
    }

    fun selectTabByKey(key: String) {
        val tab = IGseekTab.entries.firstOrNull { it.key == key } ?: IGseekTab.CHAT
        selectTab(tab)
    }

    fun updateLayoutPrefs(transform: (MobileLayoutPrefs) -> MobileLayoutPrefs) {
        val next = transform(_state.value.layoutPrefs)
        store.saveLayoutPrefs(next)
        _state.update { it.copy(layoutPrefs = next) }
        IGseekQuickWidget.requestUpdate(app)
        viewModelScope.launch {
            val s = getFreshSession()
            if (s != null && !s.isGuest && _state.value.isOnline) {
                firestore.saveProfilePrefs(s, if (next.darkTheme) "dark" else "light", next.accent.id, next.language)
            }
        }
    }

    fun updateServerBaseUrl(@Suppress("UNUSED_PARAMETER") url: String) {
        // Server endpoint is locked to official IGseek backend to preserve subscription integrity.
        val official = store.getServerBaseUrl()
        _state.update { it.copy(serverBaseUrl = official) }
    }

    fun handleAiPushNotification(event: PushNotificationEvent) {
        val layout = _state.value.layoutPrefs
        val isEn = layout.language == "en"
        if (!layout.notificationsEnabled) {
            showToast(
                if (isEn) "Notifications are turned off in IGseek Settings"
                else "Уведомления выключены в настройках IGseek"
            )
            return
        }
        val hasPerm = IGseekNotificationManager.hasNotificationPermission(app)
        val delivered = IGseekNotificationManager.triggerOrSchedule(app, event)
        if (!hasPerm) {
            showToast(
                if (isEn) "Allow notification permission in Android settings for push reminders"
                else "Разрешите уведомления в настройках Android, чтобы напоминание пришло"
            )
            return
        }
        if (event.delaySeconds > 0 || !event.scheduledAt.isNullOrBlank()) {
            val formattedTime = event.scheduledAt?.let { iso ->
                runCatching {
                    val zdt = Instant.parse(iso).atZone(ZoneId.systemDefault())
                    DateTimeFormatter.ofPattern("dd.MM HH:mm").format(zdt)
                }.getOrNull()
            } ?: run {
                val mins = (event.delaySeconds / 60).coerceAtLeast(1)
                if (isEn) "in $mins min" else "через $mins мин"
            }
            showToast(
                if (isEn) "Push reminder scheduled ($formattedTime)"
                else "Push-напоминание запланировано ($formattedTime)"
            )
        } else if (!delivered) {
            showToast("${event.title}: ${event.body}".take(110))
        }
    }

    fun sendTestNotification() {
        val isEn = _state.value.layoutPrefs.language == "en"
        val delivered = IGseekNotificationManager.showNotification(
            context = app,
            title = if (isEn) "IGseek AI Push Ready" else "IGseek AI: уведомления работают",
            body = if (isEn) "AI can now notify you about Google Tasks, Calendar, Gmail, and reminders."
            else "ИИ теперь может присылать уведомления по Google Tasks, Calendar, Gmail и напоминаниям.",
            source = "general"
        )
        showToast(
            if (delivered) {
                if (isEn) "Test push notification sent" else "Тестовое push-уведомление отправлено"
            } else {
                if (isEn) "Allow notification permission in Android settings" else "Разрешите уведомления в настройках Android"
            }
        )
    }

    fun showToast(message: String) {
        _state.update { it.copy(toastMessage = message) }
    }

    fun consumeToast() {
        _state.update { it.copy(toastMessage = null) }
    }

    fun clearKeyRedeemError() {
        _state.update { it.copy(keyRedeemError = null) }
    }

    // ==================== PROJECTS ====================

    fun createProject(name: String) {
        val clean = name.trim().take(80)
        if (clean.isBlank()) return
        val proj = ProjectFolder(newSafeId("proj"), clean, System.currentTimeMillis())
        store.upsertProject(proj)
        _state.update { it.copy(projects = store.listProjects(), activeProjectId = proj.id) }
        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncProject(it, proj) }
        }
    }

    fun selectProject(projectId: String?) {
        _state.update { it.copy(activeProjectId = projectId) }
    }

    fun deleteProject(projectId: String) {
        store.deleteProject(projectId)
        _state.update {
            it.copy(
                projects = store.listProjects(),
                chats = store.listChats(),
                activeProjectId = if (it.activeProjectId == projectId) null else it.activeProjectId
            )
        }
        viewModelScope.launch {
            getFreshSession()?.let { firestore.deleteProject(it, projectId) }
        }
    }

    // ==================== SHARE SHEET & VOICE ====================

    fun onIncomingShare(payload: SharedIncomingPayload) {
        _state.update { st ->
            val combinedDraft = listOfNotNull(
                st.draftInput.takeIf { it.isNotBlank() },
                payload.text?.takeIf { it.isNotBlank() }
            ).joinToString("\n\n")
            val nextAttachments = if (payload.attachment != null) {
                st.pendingAttachments + payload.attachment
            } else st.pendingAttachments
            st.copy(
                activeTab = IGseekTab.CHAT,
                draftInput = combinedDraft,
                pendingAttachments = nextAttachments
            )
        }
        showToast("Данные добавлены в чат IGseek")
    }

    fun appendVoiceTranscript(transcript: String) {
        val clean = transcript.trim()
        if (clean.isBlank()) return
        _state.update { st ->
            val next = if (st.draftInput.isBlank()) clean else "${st.draftInput.trimEnd()} $clean"
            st.copy(draftInput = next)
        }
    }

    // ==================== CHAT ====================

    fun updateDraft(text: String) {
        _state.update { it.copy(draftInput = text) }
    }

    /** Rewind this chat to an edited user prompt and generate a fresh assistant reply. */
    fun editMessage(messageId: String, updatedText: String) {
        val st = _state.value
        val text = updatedText.trim()
        if (st.isStreaming || text.isBlank() || st.activeChatId.isBlank()) return

        val current = store.listMessages(st.activeChatId)
        val index = current.indexOfFirst { it.id == messageId && it.role == "user" }
        if (index < 0) return
        val original = current[index]
        if (original.content.trim() == text) return

        val edited = original.copy(content = text, isQueuedOffline = false, isError = false)
        val removed = current.drop(index + 1)
        removed.forEach { store.deleteMessage(it.id) }
        store.upsertMessage(edited)
        val history = current.take(index) + edited

        _state.update {
            it.copy(messages = history, draftInput = "", pendingAttachments = emptyList(), pendingImage = null)
        }

        val chat = st.chats.firstOrNull { it.id == st.activeChatId }
        val updatedChat = chat?.copy(
            title = if (index == 0) text.replace("\n", " ").take(44) else chat.title,
            updatedAtMs = System.currentTimeMillis()
        )
        if (updatedChat != null) store.upsertChat(updatedChat)

        if (!st.isOnline) {
            showToast(if (st.layoutPrefs.language == "en") "Edited prompt saved locally. Connect to regenerate the reply." else "Запрос изменён локально. Подключитесь к сети, чтобы получить новый ответ.")
            return
        }

        // Finish cloud rewind before starting generation, so old replies cannot race back into sync.
        viewModelScope.launch {
            val session = getFreshSession()
            if (session != null && session.isCloudSynced) {
                removed.forEach { old -> runCatching { firestore.deleteChatMessage(session, old.id) } }
                runCatching { firestore.syncMessage(session, edited, index) }
                if (updatedChat != null) runCatching { firestore.syncChat(session, updatedChat) }
            }
            executeChatStream(
                chatId = st.activeChatId,
                history = history,
                model = st.selectedModel,
                agent = st.selectedAgent,
                webSearch = st.webSearchEnabled,
                reasoning = st.reasoningEnabled,
                councilMode = st.councilModeEnabled,
                imageMode = false,
                attachments = emptyList(),
                idempotencyKey = UUID.randomUUID().toString()
            )
        }
    }

    fun setModel(model: AiModelId) {
        _state.update { it.copy(selectedModel = model) }
    }

    fun setAgent(agent: AgentRoleId) {
        val st = _state.value
        val isProAgent = agent == AgentRoleId.CODER || agent == AgentRoleId.HACKER || agent == AgentRoleId.CREATIVE
        if (isProAgent && !st.subscription.isPro) {
            val isEn = st.layoutPrefs.language == "en"
            showToast(
                if (isEn) "${agent.label("en")} agent is available in IGseek Pro"
                else "Спецагент «${agent.label("ru")}» доступен в IGseek Pro"
            )
            openProSheet()
            return
        }
        _state.update { it.copy(selectedAgent = agent) }
    }

    fun buildCurrentChatMarkdown(): String {
        val st = _state.value
        val isEn = st.layoutPrefs.language == "en"
        val title = st.chats.firstOrNull { it.id == st.activeChatId }?.title?.ifBlank { "IGseek Chat" } ?: "IGseek Chat"
        val sb = StringBuilder()
        sb.append("# ").append(title).append("\n\n")
        st.messages.forEach { m ->
            val speaker = if (m.role == "user") (if (isEn) "User" else "Пользователь") else "IGseek"
            sb.append("## ").append(speaker).append("\n")
            sb.append(m.content).append("\n\n")
        }
        return sb.toString()
    }

    fun toggleWebSearch() {
        _state.update { it.copy(webSearchEnabled = !it.webSearchEnabled) }
    }

    fun toggleReasoning() {
        val st = _state.value
        if (!st.reasoningEnabled && !st.subscription.isPro) {
            val isEn = st.layoutPrefs.language == "en"
            showToast(
                if (isEn) "Deep Reasoning mode is an IGseek Pro feature"
                else "Режим Deep Reasoning доступен в IGseek Pro"
            )
            openProSheet()
            return
        }
        _state.update { it.copy(reasoningEnabled = !it.reasoningEnabled) }
    }

    fun toggleCouncilMode() {
        val st = _state.value
        if (!st.councilModeEnabled && !st.subscription.isPro) {
            val isEn = st.layoutPrefs.language == "en"
            showToast(
                if (isEn) "⚔️ AI Council (2 parallel experts + synthesis) is an IGseek Pro feature"
                else "⚔️ Совет ИИ (2 эксперта + синтез) доступен в IGseek Pro"
            )
            openProSheet()
            return
        }
        _state.update { it.copy(councilModeEnabled = !it.councilModeEnabled) }
    }

    fun enhanceDraftPrompt() {
        val st = _state.value
        val draft = st.draftInput.trim()
        val isEn = st.layoutPrefs.language == "en"
        if (draft.length < 3 || st.isEnhancingPrompt) return
        if (!st.subscription.isPro) {
            showToast(
                if (isEn) "✨ 1-Click Magic Prompt Enhancer is an IGseek Pro feature"
                else "✨ Усиление промпта в 1 клик доступно в IGseek Pro"
            )
            openProSheet()
            return
        }
        _state.update { it.copy(isEnhancingPrompt = true) }
        viewModelScope.launch {
            val session = kotlinx.coroutines.withTimeoutOrNull(1200L) { getFreshSession() } ?: _state.value.session
            runCatching { api.enhancePrompt(session, draft) }
                .onSuccess { enhanced ->
                    _state.update { it.copy(draftInput = enhanced, isEnhancingPrompt = false) }
                    showToast(if (isEn) "✨ Prompt enhanced!" else "✨ Промпт усилен!")
                }
                .onFailure { err ->
                    _state.update { it.copy(isEnhancingPrompt = false) }
                    showToast(err.message ?: if (isEn) "Failed to enhance prompt" else "Не удалось усилить промпт")
                }
        }
    }

    fun toggleImageMode() {
        val st = _state.value
        if (!st.imageModeEnabled && !st.subscription.isPro && !store.canUseFreeQuota("image", FREE_IMAGE_LIMIT)) {
            val isEn = st.layoutPrefs.language == "en"
            showToast(
                if (isEn) "Free daily photo limit ($FREE_IMAGE_LIMIT/$FREE_IMAGE_LIMIT) reached. Upgrade to IGseek Pro for unlimited photos."
                else "Дневной лимит фото ($FREE_IMAGE_LIMIT/$FREE_IMAGE_LIMIT) исчерпан. Откройте IGseek Pro для безлимита."
            )
            openProSheet()
            return
        }
        _state.update { it.copy(imageModeEnabled = !it.imageModeEnabled) }
    }

    fun addAttachment(attachment: ChatAttachment) {
        _state.update { it.copy(pendingAttachments = (it.pendingAttachments + attachment).take(4)) }
    }

    fun removeAttachment(name: String) {
        _state.update { it.copy(pendingAttachments = it.pendingAttachments.filterNot { a -> a.name == name }) }
    }

    fun createNewChat() {
        val projectId = _state.value.activeProjectId
        val chat = ChatThread(
            id = newSafeId("chat"),
            title = defaultChatTitle(),
            updatedAtMs = System.currentTimeMillis(),
            projectId = projectId
        )
        store.upsertChat(chat)
        _state.update {
            it.copy(
                chats = store.listChats(),
                activeChatId = chat.id,
                messages = emptyList(),
                activeTab = IGseekTab.CHAT
            )
        }
        IGseekQuickWidget.requestUpdate(app)
        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncChat(it, chat) }
        }
    }

    fun openFreshChatFromWidget() {
        val current = _state.value
        if (current.messages.isEmpty() && current.activeChatId.isNotBlank()) {
            _state.update { it.copy(activeTab = IGseekTab.CHAT, imageModeEnabled = false) }
        } else {
            createNewChat()
            _state.update { it.copy(imageModeEnabled = false) }
        }
    }

    fun openImageModeFromWidget() {
        openFreshChatFromWidget()
        val st = _state.value
        if (!st.imageModeEnabled) {
            toggleImageMode()
        }
    }

    fun openChatFromWidget(chatId: String) {
        val exists = store.listChats().any { it.id == chatId }
        if (exists) {
            selectChat(chatId)
        } else {
            selectTab(IGseekTab.CHAT)
        }
    }

    fun selectChat(chatId: String) {
        val localMsgs = store.listMessages(chatId)
        _state.update {
            it.copy(
                activeChatId = chatId,
                messages = localMsgs,
                activeTab = IGseekTab.CHAT
            )
        }
        if (_state.value.isOnline) {
            viewModelScope.launch {
                val session = getFreshSession() ?: return@launch
                if (!session.isCloudSynced) return@launch
                val (remoteMsgs, authoritative) = runCatching {
                    firestore.fetchMessagesForChatWithAuthority(session, chatId)
                }.getOrNull() ?: return@launch
                runCatching { reconcileChatMessages(session, chatId, remoteMsgs, authoritative) }
                if (_state.value.activeChatId == chatId && !_state.value.isStreaming) {
                    _state.update { it.copy(messages = store.listMessages(chatId)) }
                }
            }
        }
    }

    /**
     * Merges the cloud copy of a chat into the local DB:
     * - remote fields win, but local-only data (swipe variants, images, bookmarks, events) is kept
     *   when the remote copy lacks it (previously remote rows overwrote local swipes);
     * - local messages that were removed on another device (e.g. rewound by editing an earlier
     *   message on the web) are deleted instead of being re-uploaded and "piling up";
     * - genuinely new local messages are uploaded.
     */
    private suspend fun reconcileChatMessages(
        session: AuthSession,
        chatId: String,
        remoteMsgs: List<ChatMessageItem>,
        authoritative: Boolean
    ) {
        val streamingId = activeStreamingMessage?.id
        val local = store.listMessages(chatId)
        val remoteIds = remoteMsgs.map { it.id }.toSet()
        val latestRemoteMs = remoteMsgs.maxOfOrNull { it.createdAtMs } ?: 0L
        val cutoffMs = System.currentTimeMillis() - 10 * 60_000L
        local.filter { it.id !in remoteIds && it.id != streamingId }.forEach { msg ->
            val removedRemotely = authoritative && remoteMsgs.isNotEmpty() &&
                !msg.isQueuedOffline &&
                msg.createdAtMs < cutoffMs &&
                msg.createdAtMs < latestRemoteMs
            if (removedRemotely) {
                store.deleteMessage(msg.id)
            } else if (!msg.isError && !msg.isQueuedOffline) {
                val pos = local.indexOfFirst { it.id == msg.id }.coerceAtLeast(0)
                runCatching { firestore.syncMessage(session, msg, pos) }
            }
        }
        remoteMsgs.forEach { remote ->
            if (remote.id == streamingId) return@forEach
            store.upsertMessage(mergeRemoteMessage(remote, local.firstOrNull { it.id == remote.id }))
        }
    }

    private fun mergeRemoteMessage(remote: ChatMessageItem, local: ChatMessageItem?): ChatMessageItem {
        if (local == null) return remote
        val useRemoteVariants = remote.variants.isNotEmpty() && remote.variants.size >= local.variants.size
        val variants = if (useRemoteVariants) {
            remote.variants.mapIndexed { i, v ->
                val lv = local.variants.getOrNull(i)
                if (v.images.isEmpty() && lv != null && lv.images.isNotEmpty() && lv.content == v.content) {
                    v.copy(images = lv.images)
                } else v
            }
        } else {
            local.variants
        }
        val activeIdx = if (useRemoteVariants) remote.activeVariantIndex else local.activeVariantIndex
        return remote.copy(
            content = remote.content.ifBlank { local.content },
            reasoning = remote.reasoning.ifBlank { local.reasoning },
            images = remote.images.ifEmpty { local.images },
            webSources = remote.webSources.ifEmpty { local.webSources },
            calendarEvents = remote.calendarEvents.ifEmpty { local.calendarEvents },
            taskEvents = remote.taskEvents.ifEmpty { local.taskEvents },
            gmailEvents = remote.gmailEvents.ifEmpty { local.gmailEvents },
            attachmentNames = remote.attachmentNames.ifEmpty { local.attachmentNames },
            isBookmarked = local.isBookmarked,
            variants = variants,
            activeVariantIndex = activeIdx.coerceIn(0, (variants.size - 1).coerceAtLeast(0))
        )
    }

    fun toggleSaveChat(chatId: String) {
        val chat = _state.value.chats.firstOrNull { it.id == chatId } ?: return
        val updated = chat.copy(isSaved = !chat.isSaved, updatedAtMs = System.currentTimeMillis())
        store.upsertChat(updated)
        _state.update { it.copy(chats = store.listChats()) }
        showToast(if (updated.isSaved) "Чат добавлен в Сохранённое" else "Убрано из Сохранённого")
        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncChat(it, updated) }
        }
    }

    fun toggleBookmarkMessage(messageId: String) {
        val current = _state.value.messages.firstOrNull { it.id == messageId }
            ?: _state.value.bookmarkedMessages.firstOrNull { it.id == messageId }
            ?: return
        val updated = current.copy(isBookmarked = !current.isBookmarked)
        store.upsertMessage(updated)
        _state.update { st ->
            st.copy(
                messages = if (st.activeChatId == updated.chatId) store.listMessages(st.activeChatId) else st.messages,
                bookmarkedMessages = store.listBookmarkedMessages()
            )
        }
        showToast(if (updated.isBookmarked) "Сообщение сохранено" else "Удалено из сохранённых")
    }

    fun renameChat(chatId: String, rawTitle: String) {
        val title = rawTitle.trim().take(120)
        if (title.isBlank()) {
            showToast("Название чата не может быть пустым")
            return
        }
        val chat = _state.value.chats.firstOrNull { it.id == chatId } ?: return
        val updated = chat.copy(title = title, updatedAtMs = System.currentTimeMillis())
        store.upsertChat(updated)
        _state.update { it.copy(chats = store.listChats()) }
        showToast("Название чата сохранено")
        viewModelScope.launch {
            val session = getFreshSession() ?: return@launch
            runCatching { firestore.syncChat(session, updated) }
                .onFailure { showToast("Не удалось синхронизировать название") }
        }
    }

    fun deleteChat(chatId: String) {
        store.deleteChat(chatId)
        var chats = store.listChats()
        if (chats.isEmpty()) {
            val fresh = ChatThread(newSafeId("chat"), defaultChatTitle(), System.currentTimeMillis())
            store.upsertChat(fresh)
            chats = listOf(fresh)
        }
        val nextActive = if (_state.value.activeChatId == chatId) chats.first().id else _state.value.activeChatId
        _state.update {
            it.copy(
                chats = chats,
                activeChatId = nextActive,
                messages = store.listMessages(nextActive),
                bookmarkedMessages = store.listBookmarkedMessages()
            )
        }
        viewModelScope.launch {
            getFreshSession()?.let { firestore.deleteChat(it, chatId) }
        }
    }

    fun startPromptInChat(prompt: String) {
        _state.update { it.copy(activeTab = IGseekTab.CHAT, draftInput = prompt) }
        sendMessage(prompt)
    }

    fun regenerateLastReply(targetMessageId: String? = null) {
        val st = _state.value
        if (st.isStreaming) return
        val targetIndex = if (targetMessageId != null) {
            st.messages.indexOfFirst { it.id == targetMessageId && it.role == "assistant" }
        } else {
            st.messages.indexOfLast { it.role == "assistant" }
        }
        if (targetIndex < 0) return
        val targetMsg = st.messages[targetIndex]
        val historyBefore = st.messages.take(targetIndex)
        if (historyBefore.none { it.role == "user" }) return

        // Swipe history is always preserved (it used to be wiped whenever Pro status was not loaded
        // yet). Switching between versions is still a Pro feature in selectMessageVariant.
        val existingVariants = run {
            when {
                targetMsg.variants.isNotEmpty() -> {
                    val list = targetMsg.variants.toMutableList()
                    val idx = targetMsg.activeVariantIndex.coerceIn(0, list.lastIndex)
                    if (targetMsg.content.isNotBlank() && list[idx].content.isBlank()) {
                        list[idx] = list[idx].copy(
                            content = targetMsg.content,
                            reasoning = targetMsg.reasoning,
                            images = targetMsg.images,
                            webSources = targetMsg.webSources
                        )
                    }
                    list.filter { it.content.isNotBlank() || it.images.isNotEmpty() }.takeLast(10)
                }
                targetMsg.content.isNotBlank() || targetMsg.images.isNotEmpty() -> listOf(
                    MessageVariant(
                        content = targetMsg.content,
                        reasoning = targetMsg.reasoning,
                        images = targetMsg.images,
                        webSources = targetMsg.webSources,
                        createdAtMs = targetMsg.createdAtMs
                    )
                )
                else -> emptyList()
            }
        }

        executeChatStream(
            chatId = st.activeChatId,
            history = historyBefore,
            model = st.selectedModel,
            agent = st.selectedAgent,
            webSearch = st.webSearchEnabled,
            reasoning = st.reasoningEnabled,
            councilMode = st.councilModeEnabled,
            imageMode = st.imageModeEnabled,
            attachments = emptyList(),
            idempotencyKey = UUID.randomUUID().toString(),
            existingAssistantId = targetMsg.id,
            existingCreatedAtMs = targetMsg.createdAtMs,
            previousVariants = existingVariants
        )
    }

    fun selectMessageVariant(messageId: String, variantIndex: Int) {
        val st = _state.value
        val isEn = st.layoutPrefs.language == "en"
        if (!st.subscription.isPro) {
            showToast(
                if (isEn) "📜 Switching past reply versions is an IGseek Pro feature"
                else "📜 Возврат к прошлым вариантам ответа доступен в IGseek Pro"
            )
            openProSheet()
            return
        }
        val target = st.messages.firstOrNull { it.id == messageId } ?: return
        if (variantIndex !in target.variants.indices) return
        val chosen = target.variants[variantIndex]
        val updated = target.copy(
            content = chosen.content,
            reasoning = chosen.reasoning,
            images = chosen.images,
            webSources = chosen.webSources,
            activeVariantIndex = variantIndex,
            isError = false
        )
        store.upsertMessage(updated)
        val updatedList = store.listMessages(target.chatId)
        _state.update {
            it.copy(messages = if (it.activeChatId == target.chatId) updatedList else it.messages)
        }
        showToast(if (isEn) "Switched to version #${variantIndex + 1}" else "Выбран вариант #${variantIndex + 1}")
        viewModelScope.launch {
            val s = getFreshSession()
            if (s != null && !s.isGuest) {
                val pos = updatedList.indexOfFirst { it.id == updated.id }.coerceAtLeast(0)
                firestore.syncMessage(s, updated, pos + 1)
            }
        }
    }

    fun sendMessage(overrideText: String? = null) {
        val st = _state.value
        val text = (overrideText ?: st.draftInput).trim()
        val attachments = st.pendingAttachments
        if ((text.isBlank() && attachments.isEmpty()) || st.isStreaming) return

        val isEn = st.layoutPrefs.language == "en"
        val isDirectImgCmd = st.imageModeEnabled ||
            text.startsWith("/img ", ignoreCase = true) ||
            text.startsWith("/imagine ", ignoreCase = true)
        if (isDirectImgCmd && !st.subscription.isPro) {
            if (!store.canUseFreeQuota("image", FREE_IMAGE_LIMIT)) {
                showToast(
                    if (isEn) "Free daily photo limit ($FREE_IMAGE_LIMIT/$FREE_IMAGE_LIMIT) reached. Chat stays unlimited — upgrade to Pro for unlimited photos."
                    else "Дневной лимит фото ($FREE_IMAGE_LIMIT/$FREE_IMAGE_LIMIT) исчерпан. Чат остаётся безлимитным — откройте Pro для безлимитных фото."
                )
                openProSheet()
                return
            }
            if (attachments.any { it.mimeType.startsWith("image/") }) {
                showToast(
                    if (isEn) "Reference photo editing is an IGseek Pro feature"
                    else "Редактирование фото по референсу доступно в IGseek Pro"
                )
                openProSheet()
                return
            }
        }

        val chatId = st.activeChatId.ifBlank { newSafeId("chat") }
        val userMsgId = newSafeId("msg")
        val now = System.currentTimeMillis()

        val userMsg = ChatMessageItem(
            id = userMsgId,
            chatId = chatId,
            role = "user",
            content = text.ifBlank { "Проанализируй прикреплённые файлы" },
            attachmentNames = attachments.map { it.name },
            createdAtMs = now,
            isQueuedOffline = !st.isOnline
        )
        store.upsertMessage(userMsg)

        val currentChat = st.chats.firstOrNull { it.id == chatId }
        val newTitle = if (currentChat == null || isPlaceholderChatTitle(currentChat.title)) {
            userMsg.content.replace("\n", " ").take(44).ifBlank { defaultChatTitle() }
        } else currentChat.title
        val updatedChat = ChatThread(
            id = chatId,
            title = newTitle,
            updatedAtMs = now,
            isSaved = currentChat?.isSaved ?: false,
            projectId = currentChat?.projectId ?: st.activeProjectId
        )
        store.upsertChat(updatedChat)

        val history = store.listMessages(chatId)
        _state.update {
            it.copy(
                draftInput = "",
                pendingAttachments = emptyList(),
                chats = store.listChats(),
                activeChatId = chatId,
                messages = history
            )
        }

        // Sync chat + user message to Firestore in background
        viewModelScope.launch {
            getFreshSession()?.let { s ->
                firestore.syncChat(s, updatedChat)
                firestore.syncMessage(s, userMsg, history.size)
            }
        }

        if (!st.isOnline) {
            val queued = OutboxQueuedMessage(
                id = newSafeId("out"),
                chatId = chatId,
                messageId = userMsgId,
                text = userMsg.content,
                modelId = st.selectedModel.apiId,
                agentId = st.selectedAgent.apiId,
                webSearch = st.webSearchEnabled,
                reasoning = st.reasoningEnabled,
                imageMode = st.imageModeEnabled,
                idempotencyKey = UUID.randomUUID().toString(),
                createdAtMs = now
            )
            store.enqueueOutbox(queued)
            _state.update { it.copy(outboxCount = store.listOutbox().size) }
            showToast("Оффлайн: сообщение в очереди, отправится при появлении сети")
            return
        }

        executeChatStream(
            chatId = chatId,
            history = history,
            model = st.selectedModel,
            agent = st.selectedAgent,
            webSearch = st.webSearchEnabled,
            reasoning = st.reasoningEnabled,
            councilMode = st.councilModeEnabled,
            imageMode = st.imageModeEnabled,
            attachments = attachments,
            idempotencyKey = UUID.randomUUID().toString()
        )
    }

    fun stopStreaming() {
        api.cancelActiveStream()
        activeStreamJob?.cancel()
        activeStreamJob = null
        val partial = activeStreamingMessage
        activeStreamingMessage = null
        if (partial != null) {
            val savedPrevious = partial.variants.filter { it.content.isNotBlank() || it.images.isNotEmpty() }
            if (partial.content.isBlank() && partial.images.isEmpty() && partial.reasoning.isBlank()) {
                if (savedPrevious.isNotEmpty()) {
                    val fallback = savedPrevious.last()
                    store.upsertMessage(
                        partial.copy(
                            content = fallback.content,
                            reasoning = fallback.reasoning,
                            images = fallback.images,
                            webSources = fallback.webSources,
                            variants = savedPrevious,
                            activeVariantIndex = savedPrevious.lastIndex,
                            isError = false
                        )
                    )
                } else {
                    store.deleteMessage(partial.id)
                }
            } else {
                val partialVariant = MessageVariant(
                    content = partial.content,
                    reasoning = partial.reasoning,
                    images = partial.images,
                    webSources = partial.webSources,
                    createdAtMs = System.currentTimeMillis()
                )
                val updatedVariants = savedPrevious + partialVariant
                store.upsertMessage(
                    partial.copy(
                        isError = false,
                        variants = updatedVariants,
                        activeVariantIndex = updatedVariants.lastIndex
                    )
                )
            }
        }
        val activeId = _state.value.activeChatId
        _state.update {
            it.copy(
                isStreaming = false,
                imageModeEnabled = false,
                pendingImage = null,
                messages = if (activeId.isNotBlank()) store.listMessages(activeId) else it.messages
            )
        }
    }

    private fun executeChatStream(
        chatId: String,
        history: List<ChatMessageItem>,
        model: AiModelId,
        agent: AgentRoleId,
        webSearch: Boolean,
        reasoning: Boolean,
        councilMode: Boolean = false,
        imageMode: Boolean,
        attachments: List<ChatAttachment>,
        idempotencyKey: String,
        existingAssistantId: String? = null,
        existingCreatedAtMs: Long? = null,
        previousVariants: List<MessageVariant> = emptyList()
    ) {
        api.cancelActiveStream()
        activeStreamJob?.cancel()
        var launchedJob: kotlinx.coroutines.Job? = null
        launchedJob = viewModelScope.launch {
            val assistantId = existingAssistantId ?: newSafeId("msg")
            val nowMs = System.currentTimeMillis()
            val initialVariants = if (previousVariants.isNotEmpty()) {
                previousVariants + MessageVariant(content = "", createdAtMs = nowMs)
            } else {
                emptyList()
            }
            val newVariantIdx = if (initialVariants.isNotEmpty()) initialVariants.lastIndex else 0
            var assistantMsg = ChatMessageItem(
                id = assistantId,
                chatId = chatId,
                role = "assistant",
                content = "",
                createdAtMs = existingCreatedAtMs ?: (nowMs + 1L),
                variants = initialVariants,
                activeVariantIndex = newVariantIdx
            )
            activeStreamingMessage = assistantMsg
            store.upsertMessage(assistantMsg)
            val lastUserPrompt = history.lastOrNull { it.role == "user" }?.content.orEmpty().trim()
            val isDirectImagePrompt = imageMode ||
                lastUserPrompt.startsWith("/img ", ignoreCase = true) ||
                lastUserPrompt.startsWith("/imagine ", ignoreCase = true)
            val cleanedPrompt = lastUserPrompt
                .replace(Regex("^/(?:img|imagine)\\s+", RegexOption.IGNORE_CASE), "")
                .trim()
            val initialPendingImage = if (isDirectImagePrompt) {
                PendingImageState(
                    messageId = assistantId,
                    title = cleanedPrompt.take(48).ifBlank { "IGseek Image" },
                    prompt = cleanedPrompt
                )
            } else {
                null
            }

            _state.update {
                it.copy(
                    isStreaming = true,
                    pendingImage = initialPendingImage,
                    messages = if (it.activeChatId == chatId) store.listMessages(chatId) else it.messages
                )
            }

            val session = kotlinx.coroutines.withTimeoutOrNull(1200L) { getFreshSession() } ?: _state.value.session
            val memories = _state.value.memories
            val language = _state.value.layoutPrefs.language

            val (imgQuotaUsed, imgQuotaResetAt) = store.getQuotaUsage("image")
            val isProNow = _state.value.subscription.isPro

            runCatching {
                api.streamChat(
                    session = session,
                    history = history,
                    model = model,
                    agent = agent,
                    webSearch = webSearch,
                    reasoning = reasoning && isProNow,
                    councilMode = councilMode && isProNow,
                    imageMode = imageMode,
                    memories = memories,
                    language = language,
                    attachments = attachments,
                    idempotencyKey = idempotencyKey,
                    imageQuotaUsed = imgQuotaUsed,
                    imageQuotaResetAt = imgQuotaResetAt,
                    onDelta = { fullText ->
                        assistantMsg = assistantMsg.copy(content = fullText)
                        activeStreamingMessage = assistantMsg
                        updateStreamingMessageInUi(assistantMsg)
                    },
                    onReasoning = { fullReasoning ->
                        assistantMsg = assistantMsg.copy(reasoning = fullReasoning)
                        activeStreamingMessage = assistantMsg
                        updateStreamingMessageInUi(assistantMsg)
                    },
                    onImageStart = { imgTitle, imgPrompt ->
                        _state.update {
                            it.copy(
                                pendingImage = PendingImageState(
                                    messageId = assistantId,
                                    title = imgTitle,
                                    prompt = imgPrompt
                                )
                            )
                        }
                    },
                    onImageError = {
                        _state.update { it.copy(pendingImage = null) }
                    },
                    onImageLimit = {
                        _state.update { it.copy(pendingImage = null) }
                        showToast(
                            if (language == "en") "Free daily photo limit ($FREE_IMAGE_LIMIT/$FREE_IMAGE_LIMIT) reached. Upgrade to IGseek Pro."
                            else "Дневной лимит фото ($FREE_IMAGE_LIMIT/$FREE_IMAGE_LIMIT) исчерпан. Перейдите на IGseek Pro."
                        )
                        openProSheet()
                    },
                    onImage = { img ->
                        try {
                            if (!_state.value.subscription.isPro) {
                                store.consumeFreeQuota("image", FREE_IMAGE_LIMIT, IMAGE_QUOTA_WINDOW_MS)
                            }
                            // Called on the IO thread: shrink multi-MB base64 photos right away so that
                            // UI, SQLite and Firestore never have to deal with them (was crashing the app).
                            val safeImg = img.copy(dataUrl = ImageBlobStore.compressDataUrl(img.dataUrl, 1600, 700_000))
                            assistantMsg = assistantMsg.copy(images = (assistantMsg.images.filter { it.id != safeImg.id } + safeImg))
                            activeStreamingMessage = assistantMsg
                            _state.update { it.copy(pendingImage = null) }
                            updateStreamingMessageInUi(assistantMsg)
                            runCatching { store.upsertMessage(assistantMsg) }
                        } catch (t: Throwable) {
                            _state.update { it.copy(pendingImage = null) }
                        }
                    },
                    onSources = { sources ->
                        assistantMsg = assistantMsg.copy(webSources = sources)
                        activeStreamingMessage = assistantMsg
                        updateStreamingMessageInUi(assistantMsg)
                    },
                    onNotification = { notifEvent ->
                        handleAiPushNotification(notifEvent)
                    },
                    onCalendarEvent = { calEvt ->
                        assistantMsg = assistantMsg.copy(calendarEvents = assistantMsg.calendarEvents + calEvt)
                        activeStreamingMessage = assistantMsg
                        store.upsertMessage(assistantMsg)
                        updateStreamingMessageInUi(assistantMsg)
                    },
                    onTaskEvent = { taskEvt ->
                        assistantMsg = assistantMsg.copy(taskEvents = assistantMsg.taskEvents + taskEvt)
                        activeStreamingMessage = assistantMsg
                        store.upsertMessage(assistantMsg)
                        updateStreamingMessageInUi(assistantMsg)
                    },
                    onGmailEvent = { gmailEvt ->
                        assistantMsg = assistantMsg.copy(gmailEvents = assistantMsg.gmailEvents + gmailEvt)
                        activeStreamingMessage = assistantMsg
                        store.upsertMessage(assistantMsg)
                        updateStreamingMessageInUi(assistantMsg)
                    },
                    onMemoryUpdated = {
                        refreshMemories()
                    },
                    onTabTransition = { targetTab, reason ->
                        val isEn = _state.value.layoutPrefs.language == "en"
                        val tabLabel = when (targetTab.lowercase()) {
                            "engine" -> "Engine"
                            "flow" -> "Flow"
                            "library" -> "Library"
                            "saved" -> if (isEn) "Saved" else "Сохранённые"
                            else -> targetTab
                        }
                        showToast(
                            if (reason.isNotBlank()) "$tabLabel: ${reason.take(80)}"
                            else if (isEn) "Recommended tab: $tabLabel"
                            else "Рекомендуется вкладка: $tabLabel"
                        )
                    }
                )
            }.onSuccess { result ->
                activeStreamingMessage = null
                val finalContent = result.content.ifBlank { assistantMsg.content.ifBlank { if (language == "en") "Done." else "Готово." } }
                val finalReasoning = result.reasoning.ifBlank { assistantMsg.reasoning }
                val finalImages = if (assistantMsg.images.isNotEmpty()) {
                    assistantMsg.images
                } else {
                    withContext(Dispatchers.IO) {
                        result.images.map { img ->
                            img.copy(dataUrl = ImageBlobStore.compressDataUrl(img.dataUrl, 1600, 700_000))
                        }
                    }
                }
                val finalSources = result.webSources.ifEmpty { assistantMsg.webSources }
                val completedVariant = MessageVariant(
                    content = finalContent,
                    reasoning = finalReasoning,
                    images = finalImages,
                    webSources = finalSources,
                    createdAtMs = System.currentTimeMillis()
                )
                val finalVariants =
                    (if (previousVariants.isNotEmpty()) previousVariants + completedVariant else listOf(completedVariant)).takeLast(10)
                assistantMsg = assistantMsg.copy(
                    content = finalContent,
                    reasoning = finalReasoning,
                    images = finalImages,
                    webSources = finalSources,
                    calendarEvents = result.calendarEvents.ifEmpty { assistantMsg.calendarEvents },
                    taskEvents = result.taskEvents.ifEmpty { assistantMsg.taskEvents },
                    gmailEvents = result.gmailEvents.ifEmpty { assistantMsg.gmailEvents },
                    isError = false,
                    variants = finalVariants,
                    activeVariantIndex = (finalVariants.size - 1).coerceAtLeast(0)
                )
                val savedMsg = assistantMsg
                runCatching { withContext(Dispatchers.IO) { store.upsertMessage(savedMsg) } }
                savedMsg.images.forEach { img ->
                    runCatching { saveGeneratedImageToLibrary(img, silent = true) }
                }
                val finalMsgs = runCatching { withContext(Dispatchers.IO) { store.listMessages(chatId) } }
                    .getOrElse { _state.value.messages.map { m -> if (m.id == savedMsg.id) savedMsg else m } }
                _state.update {
                    it.copy(
                        isStreaming = false,
                        imageModeEnabled = false,
                        pendingImage = null,
                        messages = if (it.activeChatId == chatId) finalMsgs else it.messages
                    )
                }
                IGseekQuickWidget.requestUpdate(app)
                if (session != null && !session.isGuest) {
                    runCatching { firestore.syncMessage(session, savedMsg, finalMsgs.size) }
                }
            }.onFailure { err ->
                activeStreamingMessage = null
                val isCanceled = err is CancellationException ||
                    err.message?.contains("Canceled", ignoreCase = true) == true ||
                    err.message?.contains("Socket closed", ignoreCase = true) == true
                if (isCanceled) {
                    if (assistantMsg.content.isBlank() && assistantMsg.images.isEmpty() && assistantMsg.reasoning.isBlank()) {
                        if (previousVariants.isNotEmpty()) {
                            val fallback = previousVariants.last()
                            store.upsertMessage(
                                assistantMsg.copy(
                                    content = fallback.content,
                                    reasoning = fallback.reasoning,
                                    images = fallback.images,
                                    webSources = fallback.webSources,
                                    variants = previousVariants,
                                    activeVariantIndex = previousVariants.lastIndex,
                                    isError = false
                                )
                            )
                        } else {
                            store.deleteMessage(assistantMsg.id)
                        }
                    } else {
                        val partialVariant = MessageVariant(
                            content = assistantMsg.content,
                            reasoning = assistantMsg.reasoning,
                            images = assistantMsg.images,
                            webSources = assistantMsg.webSources,
                            createdAtMs = System.currentTimeMillis()
                        )
                        val savedVariants =
                            (if (previousVariants.isNotEmpty()) previousVariants + partialVariant else listOf(partialVariant)).takeLast(10)
                        store.upsertMessage(
                            assistantMsg.copy(
                                isError = false,
                                variants = savedVariants,
                                activeVariantIndex = (savedVariants.size - 1).coerceAtLeast(0)
                            )
                        )
                    }
                    _state.update {
                        it.copy(
                            isStreaming = false,
                            imageModeEnabled = false,
                            pendingImage = null,
                            messages = if (it.activeChatId == chatId) store.listMessages(chatId) else it.messages
                        )
                    }
                    return@onFailure
                }
                val isEn = _state.value.layoutPrefs.language == "en"
                val safeErr = IGseekApiClient.sanitizeErrorBrand(
                    err.message,
                    if (isEn) "Please check your internet connection and try again." else "Проверьте подключение к интернету и повторите."
                )
                assistantMsg = assistantMsg.copy(
                    content = if (isEn) "IGseek request error: $safeErr" else "Ошибка запроса IGseek: $safeErr",
                    isError = true
                )
                store.upsertMessage(assistantMsg)
                _state.update {
                    it.copy(
                        isStreaming = false,
                        imageModeEnabled = false,
                        pendingImage = null,
                        messages = if (it.activeChatId == chatId) store.listMessages(chatId) else it.messages
                    )
                }
            }
            if (activeStreamJob === launchedJob) {
                activeStreamJob = null
            }
        }
        activeStreamJob = launchedJob
    }

    private fun updateStreamingMessageInUi(msg: ChatMessageItem) {
        _state.update { st ->
            if (st.activeChatId != msg.chatId) return@update st
            val updated = st.messages.map { if (it.id == msg.id) msg else it }
            st.copy(messages = if (updated.any { it.id == msg.id }) updated else updated + msg)
        }
    }

    fun confirmCalendarEvent(messageId: String, event: CalendarEventItem) {
        val current = _state.value.messages.firstOrNull { it.id == messageId } ?: return
        val updatedEvents = current.calendarEvents.map {
            if (it.id == event.id) it.copy(confirmed = true) else it
        }
        val updatedMsg = current.copy(calendarEvents = updatedEvents)
        store.upsertMessage(updatedMsg)
        updateStreamingMessageInUi(updatedMsg)

        if (event.startTime.isNotBlank()) {
            val startMs = runCatching { Instant.parse(event.startTime).toEpochMilli() }.getOrNull()
            if (startMs != null && startMs > System.currentTimeMillis() + 60_000L) {
                val fireMs = (startMs - event.reminderMinutes.coerceAtLeast(0) * 60_000L)
                    .coerceAtLeast(System.currentTimeMillis() + 5_000L)
                handleAiPushNotification(
                    PushNotificationEvent(
                        id = "cal_${event.id}",
                        title = event.summary,
                        body = listOf(event.location, event.description).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Calendar event reminder" },
                        source = "calendar",
                        scheduledAt = Instant.ofEpochMilli(fireMs).toString()
                    )
                )
            }
        }
    }

    fun confirmTaskEvent(messageId: String, task: TaskEventItem) {
        val current = _state.value.messages.firstOrNull { it.id == messageId } ?: return
        val updatedTasks = current.taskEvents.map {
            if (it.id == task.id) it.copy(confirmed = true) else it
        }
        val updatedMsg = current.copy(taskEvents = updatedTasks)
        store.upsertMessage(updatedMsg)
        updateStreamingMessageInUi(updatedMsg)

        if (task.due.isNotBlank()) {
            val dueMs = runCatching { Instant.parse(task.due).toEpochMilli() }.getOrNull()
            if (dueMs != null && dueMs > System.currentTimeMillis() + 60_000L) {
                handleAiPushNotification(
                    PushNotificationEvent(
                        id = "task_${task.id}",
                        title = task.title,
                        body = task.notes.ifBlank { "Google Tasks reminder" },
                        source = "tasks",
                        scheduledAt = Instant.ofEpochMilli(dueMs).toString()
                    )
                )
            }
        }
    }

    fun confirmGmailEvent(messageId: String, email: GmailEventItem) {
        val current = _state.value.messages.firstOrNull { it.id == messageId } ?: return
        val updatedEmails = current.gmailEvents.map {
            if (it.id == email.id) it.copy(confirmed = true) else it
        }
        val updatedMsg = current.copy(gmailEvents = updatedEmails)
        store.upsertMessage(updatedMsg)
        updateStreamingMessageInUi(updatedMsg)
    }

    fun saveGeneratedImageToLibrary(img: GeneratedImageItem, silent: Boolean = false) {
        val item = LibraryFileItem(
            id = "lib_${img.id}",
            name = "${img.title.take(40).ifBlank { "IGseek Image" }}.jpg",
            type = "image",
            mimeType = "image/jpeg",
            sizeBytes = img.dataUrl.length.toLong(),
            source = "chat",
            chatTitle = "IGseek Image",
            updatedAt = nowIso(),
            dataUrl = img.dataUrl
        )
        val merged = (listOf(item) + _state.value.libraryFiles).distinctBy { it.id }
        store.cacheLibraryFiles(merged)
        _state.update { it.copy(libraryFiles = merged) }
        if (!silent) showToast("Изображение сохранено в Library")
        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncLibraryFile(it, item) }
        }
    }

    private fun flushOfflineOutbox() {
        viewModelScope.launch {
            val queued = store.listOutbox()
            if (queued.isEmpty()) return@launch
            for (item in queued) {
                if (!_state.value.isOnline) break
                val msgs = store.listMessages(item.chatId)
                msgs.firstOrNull { it.id == item.messageId }?.let { orig ->
                    store.upsertMessage(orig.copy(isQueuedOffline = false))
                }
                val model = AiModelId.entries.firstOrNull { it.apiId == item.modelId } ?: AiModelId.INSTINCT
                val agent = AgentRoleId.entries.firstOrNull { it.apiId == item.agentId } ?: AgentRoleId.UNIVERSAL
                store.removeOutbox(item.id)
                _state.update { it.copy(outboxCount = store.listOutbox().size) }
                executeChatStream(
                    chatId = item.chatId,
                    history = store.listMessages(item.chatId),
                    model = model,
                    agent = agent,
                    webSearch = item.webSearch,
                    reasoning = item.reasoning,
                    imageMode = item.imageMode,
                    attachments = emptyList(),
                    idempotencyKey = item.idempotencyKey
                )
            }
        }
    }

    // ==================== FLOW ====================

    fun planFlow(goal: String) {
        val clean = goal.trim()
        if (clean.isBlank()) return
        val st = _state.value
        if (!st.subscription.isPro) {
            if (!store.canUseFreeQuota("flow", FREE_FLOW_LIMIT)) {
                val isEn = st.layoutPrefs.language == "en"
                showToast(
                    if (isEn) "Free Flow limit ($FREE_FLOW_LIMIT/$FREE_FLOW_LIMIT per 12h) reached. Upgrade to IGseek Pro for unlimited Flow."
                    else "Лимит Flow на Free ($FREE_FLOW_LIMIT/$FREE_FLOW_LIMIT за 12ч) исчерпан. Откройте IGseek Pro для безлимита."
                )
                openProSheet()
                return
            }
            store.consumeFreeQuota("flow", FREE_FLOW_LIMIT, WORK_QUOTA_WINDOW_MS)
        }
        viewModelScope.launch {
            _state.update { it.copy(flowTask = FlowTaskState(goal = clean, isPlanning = true)) }
            val session = getFreshSession()
            runCatching {
                api.planFlow(session, clean, _state.value.layoutPrefs.language)
            }.onSuccess { plan ->
                _state.update {
                    it.copy(
                        flowTask = FlowTaskState(
                            title = plan.title,
                            goal = clean,
                            steps = plan.steps,
                            isPlanning = false
                        )
                    )
                }
            }.onFailure { err ->
                _state.update {
                    it.copy(flowTask = it.flowTask.copy(isPlanning = false, error = err.message ?: "Ошибка планирования"))
                }
            }
        }
    }

    fun runFlow() {
        val current = _state.value.flowTask
        if (current.steps.isEmpty() || current.isRunning) return
        viewModelScope.launch {
            _state.update { it.copy(flowTask = it.flowTask.copy(isRunning = true, error = null)) }
            val session = getFreshSession()
            val outputs = mutableListOf<Pair<String, String>>()
            val lang = _state.value.layoutPrefs.language

            for (index in current.steps.indices) {
                val step = _state.value.flowTask.steps[index]
                updateFlowStep(index) { it.copy(status = "running") }
                val res = runCatching {
                    api.executeFlowStep(session, current.goal, step, outputs, lang)
                }
                if (res.isSuccess) {
                    val out = res.getOrDefault("")
                    outputs.add(step.title to out)
                    updateFlowStep(index) { it.copy(status = "done", output = out) }
                } else {
                    updateFlowStep(index) {
                        it.copy(status = "error", output = res.exceptionOrNull()?.message ?: "Ошибка шага")
                    }
                    _state.update { it.copy(flowTask = it.flowTask.copy(isRunning = false)) }
                    return@launch
                }
            }
            _state.update { it.copy(flowTask = it.flowTask.copy(isRunning = false)) }
            showToast("Flow выполнен!")
        }
    }

    fun saveFlowResultToLibrary() {
        val task = _state.value.flowTask
        if (task.steps.isEmpty()) return
        val md = buildString {
            append("# ${task.title.ifBlank { "IGseek Flow" }}\n\n")
            append("**Цель:** ${task.goal}\n\n")
            task.steps.forEachIndexed { idx, s ->
                append("## ${idx + 1}. ${s.title}\n")
                if (s.output.isNotBlank()) append("${s.output}\n\n") else append("${s.description}\n\n")
            }
        }
        val item = LibraryFileItem(
            id = newSafeId("lib"),
            name = "${task.title.take(40).ifBlank { "flow_result" }}.md",
            type = "markdown",
            mimeType = "text/markdown",
            sizeBytes = md.toByteArray().size.toLong(),
            source = "flow",
            chatTitle = task.title.ifBlank { "Flow" },
            updatedAt = nowIso(),
            content = md
        )
        val merged = listOf(item) + _state.value.libraryFiles
        store.cacheLibraryFiles(merged)
        _state.update { it.copy(libraryFiles = merged) }
        showToast("Отчёт Flow сохранён в Library")
        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncLibraryFile(it, item) }
        }
    }

    fun resetFlow() {
        _state.update { it.copy(flowTask = FlowTaskState()) }
    }

    private fun updateFlowStep(index: Int, transform: (app.igseek.mobile.data.models.FlowStepItem) -> app.igseek.mobile.data.models.FlowStepItem) {
        _state.update { st ->
            val updated = st.flowTask.steps.mapIndexed { idx, s -> if (idx == index) transform(s) else s }
            st.copy(flowTask = st.flowTask.copy(steps = updated))
        }
    }

    // ==================== ENGINE ====================

    fun generateEngineProject(prompt: String) {
        val clean = prompt.trim()
        if (clean.isBlank() || _state.value.isEngineGenerating) return
        val st = _state.value
        if (!st.subscription.isPro) {
            if (!store.canUseFreeQuota("engine", FREE_ENGINE_LIMIT)) {
                val isEn = st.layoutPrefs.language == "en"
                showToast(
                    if (isEn) "Free Engine limit ($FREE_ENGINE_LIMIT/$FREE_ENGINE_LIMIT per 12h) reached. Upgrade to IGseek Pro for unlimited builds."
                    else "Лимит Engine на Free ($FREE_ENGINE_LIMIT/$FREE_ENGINE_LIMIT за 12ч) исчерпан. Откройте IGseek Pro для безлимита."
                )
                openProSheet()
                return
            }
            store.consumeFreeQuota("engine", FREE_ENGINE_LIMIT, WORK_QUOTA_WINDOW_MS)
        }
        viewModelScope.launch {
            _state.update { it.copy(isEngineGenerating = true, engineError = null) }
            runCatching {
                api.generateEngineProject(clean, _state.value.layoutPrefs.language)
            }.onSuccess { project ->
                store.upsertEngineProject(project)
                val all = store.listEngineProjects()
                _state.update {
                    it.copy(
                        engineProjects = all,
                        activeEngineProjectId = project.id,
                        isEngineGenerating = false
                    )
                }
                showToast("Проект «${project.title}» создан в Engine")
                getFreshSession()?.let { firestore.syncEngineProject(it, project) }
            }.onFailure { err ->
                _state.update {
                    it.copy(isEngineGenerating = false, engineError = err.message ?: "Ошибка генерации проекта")
                }
            }
        }
    }

    fun selectEngineProject(id: String) {
        _state.update { it.copy(activeEngineProjectId = id) }
    }

    fun selectEngineFile(path: String) {
        val activeId = _state.value.activeEngineProjectId ?: return
        val proj = _state.value.engineProjects.firstOrNull { it.id == activeId } ?: return
        val updated = proj.copy(activeFile = path)
        store.upsertEngineProject(updated)
        _state.update { it.copy(engineProjects = store.listEngineProjects()) }
    }

    fun deleteEngineProject(id: String) {
        store.deleteEngineProject(id)
        val remaining = store.listEngineProjects()
        _state.update {
            it.copy(
                engineProjects = remaining,
                activeEngineProjectId = if (it.activeEngineProjectId == id) remaining.firstOrNull()?.id else it.activeEngineProjectId
            )
        }
        viewModelScope.launch {
            getFreshSession()?.let { firestore.deleteEngineProject(it, id) }
        }
    }

    fun saveEngineProjectToLibrary(project: EngineProjectItem) {
        val bundle = buildString {
            append("# ${project.title}\n\n")
            project.files.forEach { f ->
                append("## ${f.path}\n```\n${f.content}\n```\n\n")
            }
        }
        val item = LibraryFileItem(
            id = newSafeId("lib"),
            name = "${project.title.take(36)}.md",
            type = "code",
            mimeType = "text/markdown",
            sizeBytes = bundle.toByteArray().size.toLong(),
            source = "engine",
            chatTitle = project.title,
            updatedAt = nowIso(),
            content = bundle
        )
        val merged = listOf(item) + _state.value.libraryFiles
        store.cacheLibraryFiles(merged)
        _state.update { it.copy(libraryFiles = merged) }
        showToast("Код проекта сохранён в Library")
        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncLibraryFile(it, item) }
        }
    }

    // ==================== LIBRARY ====================

    fun refreshLibrary() {
        viewModelScope.launch {
            val session = getFreshSession() ?: return@launch
            if (session.isGuest || !_state.value.isOnline) return@launch
            _state.update { it.copy(isLibraryLoading = true) }
            runCatching { firestore.fetchLibraryFiles(session) }
                .onSuccess { remote ->
                    val merged = (remote + _state.value.libraryFiles).distinctBy { it.id }
                    store.cacheLibraryFiles(merged)
                    _state.update { it.copy(libraryFiles = merged, isLibraryLoading = false) }
                }
                .onFailure {
                    _state.update { it.copy(isLibraryLoading = false) }
                }
        }
    }

    fun uploadToLibrary(attachment: ChatAttachment) {
        val isImage = attachment.mimeType.startsWith("image/")
        val decodedText = if (!isImage && attachment.dataUrl.contains("base64,")) {
            runCatching {
                val b64 = attachment.dataUrl.substringAfter("base64,")
                String(Base64.decode(b64, Base64.DEFAULT)).take(80_000)
            }.getOrNull()
        } else null

        val item = LibraryFileItem(
            id = newSafeId("lib"),
            name = attachment.name,
            type = if (isImage) "image" else "doc",
            mimeType = attachment.mimeType,
            sizeBytes = attachment.sizeBytes,
            source = "upload",
            chatTitle = "Загрузка",
            updatedAt = nowIso(),
            content = decodedText,
            dataUrl = if (isImage) attachment.dataUrl else null
        )
        val merged = listOf(item) + _state.value.libraryFiles
        store.cacheLibraryFiles(merged)
        _state.update { it.copy(libraryFiles = merged) }
        showToast("Файл «${attachment.name}» добавлен в Library")

        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncLibraryFile(it, item) }
        }
    }

    fun attachLibraryFileToChat(item: LibraryFileItem) {
        val dataUrl = item.dataUrl ?: run {
            val bytes = (item.content ?: item.name).toByteArray()
            "data:${item.mimeType};base64,${Base64.encodeToString(bytes, Base64.NO_WRAP)}"
        }
        addAttachment(
            ChatAttachment(
                name = item.name,
                mimeType = item.mimeType,
                dataUrl = dataUrl,
                sizeBytes = item.sizeBytes
            )
        )
        selectTab(IGseekTab.CHAT)
        showToast("«${item.name}» прикреплён к чату")
    }

    fun deleteLibraryFile(id: String) {
        val next = _state.value.libraryFiles.filterNot { it.id == id }
        store.cacheLibraryFiles(next)
        _state.update { it.copy(libraryFiles = next) }
        viewModelScope.launch {
            getFreshSession()?.let { firestore.deleteLibraryFile(it, id) }
        }
    }

    // ==================== MEMORY ====================

    fun refreshMemories() {
        viewModelScope.launch {
            val session = getFreshSession() ?: return@launch
            if (session.isGuest || !_state.value.isOnline) return@launch
            _state.update { it.copy(isMemoriesLoading = true) }
            runCatching { firestore.fetchMemories(session) }
                .onSuccess { remote ->
                    val merged = (remote + _state.value.memories).distinctBy { it.id }
                    store.cacheMemories(merged)
                    _state.update { it.copy(memories = merged, isMemoriesLoading = false) }
                    IGseekQuickWidget.requestUpdate(app)
                }
                .onFailure {
                    _state.update { it.copy(isMemoriesLoading = false) }
                }
        }
    }

    fun addMemory(content: String, kind: String) {
        val clean = content.trim()
        if (clean.isBlank()) return
        val st = _state.value
        if (!st.subscription.isPro && st.memories.size >= FREE_MEMORY_LIMIT) {
            val isEn = st.layoutPrefs.language == "en"
            showToast(
                if (isEn) "Free includes up to $FREE_MEMORY_LIMIT memories. Upgrade to IGseek Pro for unlimited Cloud Memory."
                else "На Free доступно до $FREE_MEMORY_LIMIT записей памяти. Откройте IGseek Pro для безлимитной памяти."
            )
            openProSheet()
            return
        }
        val entry = MemoryEntryItem(
            id = newSafeId("mem"),
            content = clean,
            kind = kind.ifBlank { "other" },
            createdAt = nowIso()
        )
        val merged = listOf(entry) + _state.value.memories
        store.cacheMemories(merged)
        _state.update { it.copy(memories = merged) }
        showToast("Факт сохранён в память")

        viewModelScope.launch {
            getFreshSession()?.let { firestore.syncMemory(it, entry) }
        }
    }

    fun deleteMemory(id: String) {
        val next = _state.value.memories.filterNot { it.id == id }
        store.cacheMemories(next)
        _state.update { it.copy(memories = next) }
        viewModelScope.launch {
            getFreshSession()?.let { firestore.deleteMemory(it, id) }
        }
    }

    // ==================== SUBSCRIPTION ====================

    fun openProSheet() {
        _state.update { it.copy(showProSheet = true, keyRedeemError = null) }
        refreshSubscription()
    }

    fun closeProSheet() {
        _state.update { it.copy(showProSheet = false, keyRedeemError = null) }
    }

    fun refreshSubscription(showFeedback: Boolean = false) {
        viewModelScope.launch {
            var session = getFreshSession() ?: return@launch
            if (session.isGuest) return@launch
            val isEn = _state.value.layoutPrefs.language == "en"
            _state.update { it.copy(isSyncingSubscription = true) }
            try {
                val cached = store.loadSubscription(session.uid)
                if (cached != null && cached.isPro && !_state.value.subscription.isPro) {
                    _state.update { it.copy(subscription = cached) }
                }
                var subRes = api.getSubscriptionDetailed(session)
                if (subRes.unauthorized) {
                    val refreshed = getFreshSession(forceRefresh = true)
                    if (refreshed != null) {
                        session = refreshed
                        subRes = api.getSubscriptionDetailed(session)
                    }
                }
                var apiSub = subRes.subscription
                val fromFirestore = if (apiSub == null || !apiSub.isPro) {
                    runCatching { firestore.fetchProfile(session)?.subscription }.getOrNull()
                } else null

                if (fromFirestore != null && fromFirestore.isPro && fromFirestore.proof.isNullOrBlank()) {
                    // Server now recovers pro_lifetime / plan:pro and mints signed proof
                    val rechecked = api.getSubscriptionDetailed(session).subscription
                    if (rechecked != null && rechecked.isPro) {
                        apiSub = rechecked
                    }
                }

                val resolved = when {
                    apiSub != null && apiSub.isPro -> apiSub
                    fromFirestore != null && fromFirestore.isPro -> fromFirestore
                    apiSub != null -> apiSub
                    else -> null
                }

                if (resolved != null) {
                    lastSubSyncAtMs = System.currentTimeMillis()
                    store.saveSubscription(session.uid, resolved)
                    _state.update { st ->
                        if (resolved.isPro || !st.subscription.isPro) st.copy(subscription = resolved) else st
                    }
                    if (showFeedback) {
                        showToast(
                            if (resolved.isPro) {
                                if (isEn) "IGseek Pro synced with your account!"
                                else "Подписка IGseek Pro синхронизирована с аккаунтом!"
                            } else {
                                if (isEn) "Account checked: Free plan is active."
                                else "Аккаунт проверен: активен план Free."
                            }
                        )
                    }
                } else if (showFeedback) {
                    showToast(
                        if (isEn) "Could not reach subscription server. Try again in a moment."
                        else "Не удалось связаться с сервером подписки. Попробуйте через минуту."
                    )
                }
            } finally {
                _state.update { it.copy(isSyncingSubscription = false) }
            }
        }
    }

    fun redeemLicenseKey(rawKey: String, onSuccess: () -> Unit = {}) {
        val clean = rawKey.trim()
        if (clean.isBlank()) {
            _state.update { it.copy(keyRedeemError = "Введите ключ формата IGSK-XXXX-XXXX-XXXX.") }
            return
        }
        if (_state.value.isRedeemingKey) return
        viewModelScope.launch {
            var session = getFreshSession()
            if (session == null || session.isGuest || session.idToken.isBlank()) {
                val msg = "Войдите в аккаунт IGseek (через Google), чтобы активировать ключ Pro."
                _state.update { it.copy(keyRedeemError = msg) }
                showToast(msg)
                return@launch
            }
            _state.update { it.copy(isRedeemingKey = true, keyRedeemError = null) }
            val firstTry = runCatching { api.redeemLicenseKey(session!!, clean) }
            val finalTry = if (firstTry.isFailure &&
                (firstTry.exceptionOrNull()?.message?.contains("401") == true ||
                    firstTry.exceptionOrNull()?.message?.contains("Войдите", ignoreCase = true) == true)
            ) {
                val refreshed = getFreshSession(forceRefresh = true)
                if (refreshed != null && refreshed.idToken.isNotBlank()) {
                    session = refreshed
                    runCatching { api.redeemLicenseKey(refreshed, clean) }
                } else {
                    firstTry
                }
            } else {
                firstTry
            }

            finalTry
                .onSuccess { res ->
                    val activeSession = session!!
                    val sub = res.subscription
                    store.saveSubscription(activeSession.uid, sub)
                    if (!res.profileSynced && sub.isPro) {
                        viewModelScope.launch {
                            runCatching { firestore.patchProfileSubscription(activeSession, sub) }
                        }
                    }
                    _state.update {
                        it.copy(
                            isRedeemingKey = false,
                            keyRedeemError = null,
                            subscription = sub,
                            showProSheet = false
                        )
                    }
                    showToast("Ключ активирован — IGseek Pro подключён на ${sub.durationDays} дней!")
                    onSuccess()
                }
                .onFailure { err ->
                    val msg = err.message ?: "Не удалось активировать ключ"
                    _state.update { it.copy(isRedeemingKey = false, keyRedeemError = msg) }
                    showToast(msg)
                }
        }
    }
}
