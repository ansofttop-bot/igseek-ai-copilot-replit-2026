package io.igseek.remote;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Rect;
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
    private String lastNotice;
    private long speechId;
    private PhotoPicker.Layout layout;
    private PowerManager.WakeLock screen;
    private TextToSpeech tts;
    private boolean local, voiceReady, nativeRead, playbackSeen, entered;
    private int windowId;
    private long stoppingAt;
    private long started, absent, audioStart, renewed;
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
        lastStatus = lastNotice = null;
        started = SystemClock.elapsedRealtime();
        layout = new PhotoPicker.Layout();
        filename = photoName;
        flow = new ChatFlow(started, direct, filename);
        receipt = result;
        ShotProvider.offer(this,filename,photoUri);
        stoppingAt = 0; absent = 0; entered = local = voiceReady = nativeRead = playbackSeen = false;
        repeat.clear();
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
        if (detail.equals(lastNotice)) return;
        lastNotice = detail;
        PendingIntent stop = PendingIntent.getBroadcast(this, 0, new Intent(this, Stop.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_status).setContentTitle("Приёмник • DeepSeek")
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
            stop("Не удалось распознать интерфейс DeepSeek.");
        }
        if (running()) {
            long delay = local ? 1000 : 450;
            if (voiceReady || nativeRead) {
                long left = repeat.remaining(SystemClock.elapsedRealtime());
                if (left > 0) delay = Math.min(delay,left);
                else delay = 150;
            }
            timer.postDelayed(this::poll, delay);
        }
    }
    private void update(long now) {
        if (getSystemService(KeyguardManager.class).isKeyguardLocked() ||
                !getSystemService(PowerManager.class).isInteractive()) {
            stop("Экран заблокирован."); return;
        }
        if (!AudioGuard.headphones(this)) { stop("Проверьте вывод звука в наушники."); return; }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null && entered && (flow.submitted() || flow.map.awaitingUpload()) &&
                ((!local && !nativeRead) || repeat.text().isEmpty())) {
            if (now - renewed >= 240000L) keepAwake();
            return;
        }
        // A missing tree during a DeepSeek redraw is not a switch to another app.
        if (root == null && (local || nativeRead) && !repeat.text().isEmpty()) {
            if (now - renewed >= 240000L) keepAwake();
            if (local && voiceReady && repeat.due(now)) speakLocal();
            if (nativeRead && repeat.due(now) && !getSystemService(AudioManager.class).isMusicActive()) {
                nativeRead = false;
                startLocal();
            }
            return;
        }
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
                notice("Проверяю вложение в DeepSeek…");
            }
            return;
        }
        if (!APP.equals(pkg)) {
            if (absent == 0) absent = now;
            if (entered && now - absent > 2000) { stop("Окно DeepSeek закрыто."); return; }
            if (!entered && now - started > 30000) stop("DeepSeek не открыл окно отправки.");
            return;
        }
        entered = true; absent = 0;
        int currentWindow = root.getWindowId();
        if (now - renewed >= 240000L) keepAwake();
        if (local) {
            if (voiceReady && repeat.due(now)) speakLocal();
            return;
        }
        ChatWindow view = new ChatWindow(root, flow.submitted() ? null : filename);
        ChatFlow.Screen s = view.screen;
        if (nativeRead) {
            if (currentWindow == windowId && now - audioStart <= 15000) repeat.recover(s);
            boolean media = getSystemService(AudioManager.class).isMusicActive();
            if (!playbackSeen && (media || s.reading)) {
                playbackSeen = true;
                repeat.started(now);
                notice("Читает DeepSeek • повтор через 2:15");
            }
            if (!playbackSeen && now - audioStart > 15000) {
                if (!repeat.text().isEmpty()) { nativeRead = false; startLocal(); return; }
                retryReading(now);
                return;
            }
            if (!repeat.due(now)) {
                if (repeat.prepare(s,currentWindow == windowId,now)) scrollAnswer(view,currentWindow);
                return;
            }
            if (s.generating || !s.draft.isEmpty() || s.attachments != 0) {
                stop("Чат изменился. Повтор остановлен."); return;
            }
            if (stoppingAt != 0 && now - stoppingAt > 4000 && (media || s.reading)) {
                notice("Жду остановки предыдущей озвучки…");
                return;
            }
            if (media || s.reading) {
                if (stoppingAt == 0 && currentWindow == windowId && !s.ambiguous) {
                    if (s.reading && view.click(Kind.STOP_READ)) stoppingAt = now;
                    else if (!s.reading && s.read && !repeat.text().isEmpty() &&
                            repeat.text().equals(s.answer) && view.click(Kind.READ)) stoppingAt = now;
                }
                return;
            }
            if (stoppingAt != 0 && now - stoppingAt < 350) return;
            if (stoppingAt != 0 && !repeat.text().isEmpty()) {
                nativeRead = false;
                startLocal();
                return;
            }
            switch (repeat.replay(s, currentWindow == windowId, now)) {
                case SCROLL: scrollAnswer(view,currentWindow); break;
                case NATIVE: readNative(view, now); break;
                case LOCAL: nativeRead = false; startLocal(); break;
                case FAIL: stop("Чат изменился. Повтор остановлен."); break;
                default: break;
            }
            return;
        }
        ChatFlow.Action action = flow.step(s,now);
        if (!receipt.isDone() && action == ChatFlow.Action.WAIT && !flow.accepted()) {
            if (s.networkWait) notice("Ошибка сети. Жду возобновления загрузки в DeepSeek…");
            else if (flow.submitted()) notice("Жду подтверждения отправки. Повторно не отправляю.");
            else if (flow.map.awaitingUpload()) notice("Жду загрузки фото. Можно сбросить цикл с пульта.");
        }
        if (!receipt.isDone() && flow.accepted()) {
            receipt.complete(Wire.SUBMITTED);
            notice("Поле очистилось. Жду готовый ответ…");
        }
        switch (action) {
            case SCROLL:
                scrollAnswer(view,currentWindow);
                break;
            case NEW_CHAT:
                if (!view.click(Kind.NEW_CHAT)) stop("Не удалось выбрать новый чат.");
                break;
            case OPEN_ADD:
                if (!view.click(Kind.ADD)) { stop("Не удалось открыть меню вложений."); break; }
                notice("Ищу «Документ» или «Файлы»…");
                break;
            case OPEN_FILES:
                pickerEvents(true);
                if (!view.click(Kind.FILES)) { stop("Не удалось открыть «Файлы»."); break; }
                notice("Ищу снимок по точному имени…");
                break;
            case FILL:
                if (!view.fill()) stop("Не удалось вставить запрос к фотографии.");
                break;
            case SEND:
                if (!pressSend(view, currentWindow)) { stop("Не удалось нажать «Отправить»."); break; }
                notice("Проверяю отправку…");
                break;
            case NATIVE:
            case LOCAL:
                repeat.remember(s);
                windowId = currentWindow;
                if (s.read) readNative(view, now);
                else startLocal();
                break;
            case FAIL: stop(flow.error); break;
            default: break;
        }
    }
    private void scrollAnswer(ChatWindow view, int expectedWindow) {
        AccessibilityNodeInfo root = chatRoot();
        if (root == null || root.getWindowId() != expectedWindow || view.scrollDown()) return;
        // Some Compose lists expose no usable scroll action. Keep the swipe above the editor.
        Rect r = view.swipeArea();
        if (r.isEmpty()) return;
        Path swipe = new Path();
        swipe.moveTo(r.exactCenterX(), r.top + r.height() * .76f);
        swipe.lineTo(r.exactCenterX(), r.top + r.height() * .24f);
        dispatchGesture(new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(swipe,0,320)).build(),null,null);
    }
    private boolean pressSend(ChatWindow view, int expectedWindow) {
        AccessibilityNodeInfo root = chatRoot();
        if (root == null || root.getWindowId() != expectedWindow) return false;
        Rect bounds = view.sendTarget();
        if (bounds == null) return view.click(Kind.SEND);
        Rect window = new Rect();
        root.getBoundsInScreen(window);
        if (!window.contains(bounds) || bounds.width() > window.width()/2)
            return view.click(Kind.SEND);
        Path tap = new Path();
        tap.moveTo(bounds.exactCenterX(),bounds.exactCenterY());
        GestureDescription gesture = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(tap,0,70)).build();
        // Fall back only if Android refused to queue the gesture. Never tap twice.
        return dispatchGesture(gesture,null,null) || view.click(Kind.SEND);
    }
    private void retryReading(long now) {
        nativeRead = true;
        playbackSeen = true;
        stoppingAt = 0;
        repeat.retry(now);
        notice("Снова ищу озвучку DeepSeek…");
    }
    private void readNative(ChatWindow view, long now) {
        if (!view.click(Kind.READ)) {
            if (repeat.text().isEmpty()) retryReading(now);
            else { nativeRead = false; startLocal(); }
            return;
        }
        stoppingAt = 0; nativeRead = true; playbackSeen = false; audioStart = now;
        repeat.started(now);
        keepAwake();
        notice("Проверяю запуск озвучки DeepSeek…");
    }
    private void startLocal() {
        local = true; voiceReady = false;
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
                @Override public void onStart(String id) {
                    long start = SystemClock.elapsedRealtime();
                    timer.post(() -> {
                        if (flow == run && id.equals(speechId + ":0")) repeat.started(start);
                    });
                }
                @Override public void onDone(String id) {}
                @Override public void onError(String id) {
                    timer.post(() -> {
                        if (flow == run && id.startsWith(speechId + ":")) {
                            speechId++;
                            tts.stop();
                            repeat.retry(SystemClock.elapsedRealtime());
                            notice("Повторяю запуск голоса Android…");
                        }
                    });
                }
            });
            speakLocal();
        }));
    }
    private void speakLocal() {
        if (!running() || tts == null || !AudioGuard.headphones(this)) { stop("Нет вывода в наушники."); return; }
        String answer = repeat.text();
        int limit = Math.min(3500,TextToSpeech.getMaxSpeechInputLength());
        voiceReady = true;
        speechId++;
        repeat.started(SystemClock.elapsedRealtime());
        keepAwake();
        for (int p = 0; p < answer.length();) {
            int end = ChatFlow.chunk(answer, p, limit);
            String key = speechId + ":" + p;
            if (tts.speak(answer.substring(p,end), p == 0 ? TextToSpeech.QUEUE_FLUSH :
                    TextToSpeech.QUEUE_ADD, null, key) != TextToSpeech.SUCCESS) {
                stop("Ошибка синтеза речи Android."); return;
            }
            p = end;
        }
        notice("Читает Android • повтор через 2:15");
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
        screen = null; repeat.clear();
        try { unregisterReceiver(unplug); } catch (IllegalArgumentException ignored) {}
        getSystemService(NotificationManager.class).cancel(NOTICE);
        local = voiceReady = nativeRead = playbackSeen = entered = false;
        layout = null;
        resets.afterError();
        lastStatus = why;
        Toast.makeText(this,why,Toast.LENGTH_LONG).show();
    }
}
