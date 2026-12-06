package app.igseek.mobile

import android.app.Application
import app.igseek.mobile.data.api.FirebaseAuthApi
import app.igseek.mobile.data.api.FirestoreSyncClient
import app.igseek.mobile.data.api.IGseekApiClient
import app.igseek.mobile.data.local.LocalStore
import app.igseek.mobile.data.network.NetworkMonitor
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

class IGseekApplication : Application() {

    lateinit var okHttpClient: OkHttpClient
        private set
    lateinit var localStore: LocalStore
        private set
    lateinit var networkMonitor: NetworkMonitor
        private set
    lateinit var authApi: FirebaseAuthApi
        private set
    lateinit var firestoreSync: FirestoreSyncClient
        private set
    lateinit var apiClient: IGseekApiClient
        private set

    override fun onCreate() {
        super.onCreate()
        okHttpClient = OkHttpClient.Builder()
            .connectionPool(okhttp3.ConnectionPool(5, 30, TimeUnit.SECONDS))
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(65, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .callTimeout(90, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()

        localStore = LocalStore(this)
        networkMonitor = NetworkMonitor(this)
        authApi = FirebaseAuthApi(okHttpClient)
        firestoreSync = FirestoreSyncClient(okHttpClient)
        apiClient = IGseekApiClient(
            client = okHttpClient,
            baseUrlProvider = { localStore.getServerBaseUrl() },
            subProofProvider = {
                val uid = localStore.loadSession()?.uid
                localStore.loadSubscription(uid)?.proof
            }
        )
    }
}
