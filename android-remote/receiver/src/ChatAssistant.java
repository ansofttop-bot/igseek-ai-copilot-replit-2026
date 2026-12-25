package io.igseek.remote;

import android.accessibilityservice.AccessibilityService;
import android.app.*;
import android.content.*;
import android.media.AudioManager;
import android.os.*;
import android.speech.tts.*;
import android.view.accessibility.*;
import android.widget.Toast;
import io.igseek.receiver.R;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import static io.igseek.remote.Labels.Kind;

/** Only an in-process foreground receiver can arm this service. Idle events are ignored. */
public final class ChatAssistant extends AccessibilityService {
    static final String APP = ChatMap.CHAT;
    private static final String CHANNEL = "reading";
    private static final int NOTICE = 411;
    static ChatAssistant active;
    static String lastStatus;
    final ResetChannel resets = new ResetChannel(this);

    private final Handler timer = new Handler(Looper.getMainLooper());
    private final ChatFlow.Repeat repeat = new ChatFlow.Repeat();
    private CompletableFuture<Integer> receipt;
    private ChatFlow flow;
    private String filename;
    private boolean pickerEvents;
    private PhotoPicker.Layout layout;
    private PowerManager.WakeLock screen;
    private TextToSpeech tts;
    private boolean local, speaking, nativeRead, playbackSeen, entered;
    private int windowId;
    private long started, absent, audioStart, renewed;
    private String answer = "";
    private final BroadcastReceiver unplug = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { if (running()) stop("Наушники отключены."); }
    };

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        active = this;
        NotificationManager notices = getSystemService(NotificationManager.class);
        notices.createNotificationChannel(new NotificationChannel(CHANNEL, "Чтение ответа", NotificationManager.IMPORTANCE_LOW));
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent ignored) {}
    @Override public void onInterrupt() { if (running()) stop("Служба приостановлена."); }
    @Override public boolean onUnbind(Intent intent) {
        releaseService();
        return super.onUnbind(intent);
    }
    @Override public void onDestroy() { releaseService(); super.onDestroy(); }
    private void releaseService() {
        resets.close();
        if (running()) stop("Служба отключена.");
        if (active == this) active = null;
    }
    boolean running() { return flow != null; }

    void begin(CompletableFuture<Integer> result, boolean direct, String photoName, android.net.Uri photoUri) {
        if (running()) stop("Предыдущий сеанс завершён.");
        lastStatus = null;
        started = SystemClock.elapsedRealtime();
        layout = new PhotoPicker.Layout();
        filename = photoName;
        flow = new ChatFlow(started, direct, filename);
        receipt = result;
        ShotProvider.offer(this,filename,photoUri);
        absent = 0; entered = local = speaking = nativeRead = playbackSeen = false;
        answer = "";
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplug, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplug, filter);
        // Keep the already unlocked display awake during this user-initiated session.
        // Never wake or unlock a locked device.
        screen = getSystemService(PowerManager.class).newWakeLock(PowerManager.SCREEN_DIM_WAKE_LOCK,
            "Remote:ReadResponse");
        screen.setReferenceCounted(false);
        keepAwake();
        notice("Проверяю фото и поле запроса…");
        timer.postDelayed(this::poll, 450);
    }
    void useLauncher() { flow = new ChatFlow(started, false, filename); }

    private void pickerEvents(boolean enabled) {
        if (enabled == pickerEvents) return;
        android.accessibilityservice.AccessibilityServiceInfo info = getServiceInfo();
        if (info == null) return;
        info.packageNames = enabled ? new String[]{APP, ChatMap.FILES, ChatMap.GOOGLE_FILES} : new String[]{APP};
        setServiceInfo(info);
        pickerEvents = enabled;
    }
    private boolean systemFiles(String pkg) {
        if (!ChatMap.documents(pkg)) return false;
        try {
            int flags = getPackageManager().getApplicationInfo(pkg, 0).flags;
            return (flags & android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) { return false; }
    }
    private void keepAwake() {
        renewed = SystemClock.elapsedRealtime();
        screen.acquire(330000L);
    }
    private void notice(String detail) {
        PendingIntent stop = PendingIntent.getBroadcast(this, 0, new Intent(this, Stop.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_status).setContentTitle("Приёмник • ChatGPT")
            .setContentText(detail).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(true).setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "Стоп", stop).build()).build();
        getSystemService(NotificationManager.class).notify(NOTICE,n);
    }
    private AccessibilityNodeInfo chatRoot() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || !APP.contentEquals(root.getPackageName() == null ? "" : root.getPackageName())) return null;
        return root;
    }
    private void poll() {
        if (!running()) return;
        try {
            update(SystemClock.elapsedRealtime());
        } catch (RuntimeException e) {
            stop("Не удалось распознать интерфейс ChatGPT.");
        }
        if (running()) timer.postDelayed(this::poll, local ? 1000 : 450);
    }
    private void update(long now) {
        if (getSystemService(KeyguardManager.class).isKeyguardLocked() ||
                !getSystemService(PowerManager.class).isInteractive()) {
            stop("Экран заблокирован."); return;
        }
        if (!AudioGuard.headphones(this)) { stop("Проверьте вывод звука в наушники."); return; }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        String pkg = root == null ? "" : String.valueOf(root.getPackageName());
        if (flow.map.expectsPicker() && systemFiles(pkg)) {
            absent = 0;
            PhotoPicker picker = new PhotoPicker(root, filename);
            ChatFlow.Action action = flow.step(picker.screen, now);
            if (action == ChatFlow.Action.FAIL) { stop(flow.error); return; }
            if (action == ChatFlow.Action.WAIT && layout.switchIfNeeded(picker, now)) {
                notice("Проверяю имена в списке файлов…");
                return;
            }
            if (action == ChatFlow.Action.PICK_FILE) {
                if (!picker.select()) { stop("Не удалось выбрать сделанный снимок."); return; }
                pickerEvents(false);
                notice("Проверяю вложение в ChatGPT…");
            }
            return;
        }
        if (!APP.equals(pkg)) {
            if (absent == 0) absent = now;
            if (entered && now - absent > 2000) { stop("Окно ChatGPT закрыто."); return; }
            if (!entered && now - started > 30000) stop("ChatGPT не открыл окно отправки.");
            return;
        }
        entered = true; absent = 0;
        int currentWindow = root.getWindowId();
        if (now - renewed >= 240000L) keepAwake();
        if (local) {
            if (currentWindow != windowId) { stop("Окно чата изменилось."); return; }
            if (repeat.due(now, speaking)) speakLocal();
            return;
        }
        ChatWindow view = new ChatWindow(root, flow.submitted() ? null : filename);
        ChatFlow.Screen s = view.screen;
        if (nativeRead) {
            boolean media = getSystemService(AudioManager.class).isMusicActive();
            if (media || s.reading) playbackSeen = true;
            if (!playbackSeen && now - audioStart > 15000) {
                if (answer.isEmpty()) { stop("Не удалось подтвердить начало озвучки."); return; }
                nativeRead = false;
                startLocal();
                return;
            }
            if (!repeat.due(now, media || s.reading || s.generating)) return;
            if (currentWindow != windowId || !s.draft.isEmpty() || s.attachments != 0 ||
                    !s.answer.equals(answer)) {
                stop("Ответ больше не виден. Повтор остановлен."); return;
            }
            if (!s.read && !answer.isEmpty()) { nativeRead = false; startLocal(); return; }
            readNative(view, now);
            return;
        }
        switch (flow.step(s, now)) {
            case NEW_CHAT:
                if (!view.click(Kind.NEW_CHAT)) stop("Не удалось выбрать новый чат.");
                break;
            case OPEN_ADD:
                if (!view.click(Kind.ADD)) { stop("Не удалось открыть меню вложений."); break; }
                notice("Ищу пункт «Файлы»…");
                break;
            case OPEN_FILES:
                pickerEvents(true);
                if (!view.click(Kind.FILES)) { stop("Не удалось открыть «Файлы»."); break; }
                notice("Ищу снимок по точному имени…");
                break;
            case FILL:
                if (!view.fill()) stop("Не удалось вставить «реши».");
                break;
            case SEND:
                if (!view.click(Kind.SEND)) { stop("Не удалось нажать «Отправить»."); break; }
                receipt.complete(Wire.SUBMITTED);
                notice("Отправка нажата. Жду готовый ответ…");
                break;
            case NATIVE:
            case LOCAL:
                answer = s.answer;
                windowId = currentWindow;
                if (s.read) readNative(view, now);
                else startLocal();
                break;
            case FAIL: stop(flow.error); break;
            default: break;
        }
    }
    private void readNative(ChatWindow view, long now) {
        if (!view.click(Kind.READ)) {
            if (answer.isEmpty()) stop("Не удалось включить «Прочитать вслух».");
            else { nativeRead = false; startLocal(); }
            return;
        }
        nativeRead = true; playbackSeen = false; audioStart = now;
        repeat.started(now);
        keepAwake();
        notice("Читает ChatGPT • повтор через минуту");
    }
    private void startLocal() {
        local = speaking = true;
        notice("Подготовка русского голоса Android…");
        ChatFlow run = flow;
        tts = new TextToSpeech(this, code -> timer.post(() -> {
            if (flow != run || tts == null) return;
            if (code != TextToSpeech.SUCCESS) { stop("Синтез речи Android недоступен."); return; }
            Set<Voice> voices = tts.getVoices();
            Voice voice = voices == null ? null : voices.stream()
                .filter(v -> "ru".equals(v.getLocale().getLanguage()) && !v.isNetworkConnectionRequired()
                    && (v.getFeatures() == null || !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)))
                .max(Comparator.comparingInt(Voice::getQuality)).orElse(null);
            if (voice == null || tts.setVoice(voice) != TextToSpeech.SUCCESS) {
                stop("Установите русский голос Android для чтения без интернета."); return;
            }
            tts.setAudioAttributes(AudioGuard.MEDIA);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) {}
                @Override public void onDone(String id) {
                    if ("last".equals(id)) timer.post(() -> { if (flow == run) speaking = false; });
                }
                @Override public void onError(String id) {
                    timer.post(() -> { if (flow == run) stop("Ошибка чтения ответа."); });
                }
            });
            speakLocal();
        }));
    }
    private void speakLocal() {
        if (!running() || tts == null || !AudioGuard.headphones(this)) { stop("Нет вывода в наушники."); return; }
        int limit = Math.min(3500,TextToSpeech.getMaxSpeechInputLength());
        speaking = true;
        repeat.started(SystemClock.elapsedRealtime());
        keepAwake();
        for (int p = 0; p < answer.length();) {
            int end = ChatFlow.chunk(answer, p, limit);
            String key = end == answer.length() ? "last" : "part" + p;
            if (tts.speak(answer.substring(p,end), p == 0 ? TextToSpeech.QUEUE_FLUSH :
                    TextToSpeech.QUEUE_ADD, null, key) != TextToSpeech.SUCCESS) {
                stop("Ошибка синтеза речи Android."); return;
            }
            p = end;
        }
        notice("Читает Android • повтор через минуту");
    }

    void stop(String why) {
        if (!running()) return;
        flow = null;
        filename = null;
        try { ShotProvider.clear(this); } catch (RuntimeException ignored) {}
        try { pickerEvents(false); } catch (RuntimeException ignored) {}
        timer.removeCallbacksAndMessages(null);
        receipt.complete(Wire.CHAT_ERROR);
        receipt = null;
        if (nativeRead) {
            try {
                AccessibilityNodeInfo root = chatRoot();
                if (root != null && root.getWindowId() == windowId) new ChatWindow(root).click(Kind.STOP_READ);
            } catch (RuntimeException ignored) {}
        }
        if (tts != null) { tts.stop(); tts.shutdown(); tts = null; }
        if (screen != null && screen.isHeld()) screen.release();
        screen = null; answer = "";
        try { unregisterReceiver(unplug); } catch (IllegalArgumentException ignored) {}
        getSystemService(NotificationManager.class).cancel(NOTICE);
        local = speaking = nativeRead = playbackSeen = entered = false;
        layout = null;
        resets.afterError();
        lastStatus = why;
        Toast.makeText(this,why,Toast.LENGTH_LONG).show();
    }
}
