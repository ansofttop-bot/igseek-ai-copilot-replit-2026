package io.igseek.remote;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.util.*;
import java.util.concurrent.*;

public final class Receiver extends Panel implements Link.Listener {
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private static final class Photo {
        final Uri uri;
        final String filename;
        Photo(Uri uri, String name) { this.uri = uri; filename = name; }
    }
    private final Wire.Slot<Photo> slot = new Wire.Slot<>();
    private Button start, access;
    private ImageView image;
    private TextureView preview;
    private TextView hint, checks;
    private FrameLayout frame;
    private RearCamera camera;
    private CompletableFuture<Integer> pendingShot;
    private Link link;
    private String reason;
    private boolean armed, primaryReady;

    @Override String[] permissions() {
        ArrayList<String> p = new ArrayList<>(Arrays.asList(super.permissions()));
        p.add(Manifest.permission.CAMERA);
        if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
        return p.toArray(new String[0]);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        panel("Приёмник", "ТЕЛЕФОН  02", BLUE);
        frame = new FrameLayout(this);
        frame.setBackground(bg(0xff111b26, 20)); frame.setClipToOutline(true);
        hint = new TextView(this); hint.setGravity(Gravity.CENTER);
        hint.setTextColor(SUB); hint.setTextSize(15);
        hint.setText("Задняя камера\nСнимок появится здесь");
        preview = new TextureView(this); preview.setVisibility(View.INVISIBLE);
        image = new ImageView(this); image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        frame.addView(hint); frame.addView(preview); frame.addView(image);
        add(frame, 194, 8);
        start = button("Включить приём", BLUE, BG, 64, 16, this::toggle);
        checks = label("", 14, SUB, 16);
        access = button("Настроить озвучку и отправку", SURFACE, LIGHT, 54, 12, this::explain);
        label("Заранее войдите в DeepSeek и выберите наушники для мультимедиа. Держите приёмник открытым. По второй команде он передаст снимок в DeepSeek и попробует отправить запрос на краткое пошаговое решение.", 14, SUB, 14);
        label("Для нового снимка нажмите «Сбросить цикл» на пульте. Повтор озвучки можно остановить в уведомлении.", 14, SUB, 10);
    }

    private void explain() {
        new AlertDialog.Builder(this).setTitle("Управление DeepSeek")
            .setMessage("Включите «Приёмник • DeepSeek» в специальных возможностях. Служба сможет читать интерфейс DeepSeek и касаться кнопки отправки. После прямой передачи фото при невидимой миниатюре может уйти только текст. Если прямая передача не сработает, она откроет «Файлы» и по точному имени выберет снимок в системном окне. На время сеанса в «Файлах» будет доступен источник Remote только с этим снимком. Во время сеанса она отправляет запрос к фото и включает чтение ответа. Текст ответа не передаётся пульту.\n\nРазрешайте доступ только на своём устройстве. После работы службу можно отключить.")
            .setPositiveButton("Открыть настройки", (d,i) -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)))
            .setNegativeButton("Отмена", null).show();
    }
    Intent share(Uri photo) {
        Intent send = new Intent(Intent.ACTION_SEND).setPackage(ChatAssistant.APP)
            .setType("image/jpeg").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (photo != null) {
            send.putExtra(Intent.EXTRA_STREAM, photo);
            send.putExtra(Intent.EXTRA_TEXT, ChatFlow.PROMPT);
            send.setClipData(ClipData.newUri(getContentResolver(), "Remote", photo));
        }
        return send;
    }
    private boolean supportsShare() { return share(null).resolveActivity(getPackageManager()) != null; }
    private Intent launchChat() {
        return getPackageManager().getLaunchIntentForPackage(ChatAssistant.APP);
    }
    private boolean available() { return supportsShare() || launchChat() != null; }
    private boolean unlocked() {
        return visible && !getSystemService(KeyguardManager.class).isKeyguardLocked() &&
            getSystemService(PowerManager.class).isInteractive();
    }
    private String check() {
        if (!granted()) return "Разрешите доступ к камере, Bluetooth и уведомлениям.";
        if (!bluetoothReady() || peer == null) return "Выберите пульт в списке Bluetooth.";
        if (!available()) return "Установите приложение DeepSeek.";
        if (ChatAssistant.active == null) return "Включите службу «Приёмник • DeepSeek».";
        if (!AudioGuard.headphones(this)) return "Подключите наушники к этому телефону.";
        if (!unlocked()) return "Разблокируйте телефон.";
        return null;
    }
    @Override void refresh() {
        boolean idle = link == null;
        enable(choose, idle); enable(access, idle);
        enable(start, !idle || peer != null);
        start.setText(idle ? "Включить приём" : "Остановить приём");
        if (idle && peer != null) {
            String error = check();
            if (reason != null) note(reason, SUB);
            else note(error == null ? "Готов к работе. Включите приём." : error, error == null ? MINT : ALERT);
        }
        checks.setText("DeepSeek  " + (available() ? "✓" : "—") + "      Служба  " +
            (ChatAssistant.active != null ? "✓" : "—") + "      Наушники  " +
            (AudioGuard.headphones(this) ? "✓" : "—"));
    }
    @Override void changedPeer() { disarm(false); reason = null; }
    private void monitorSetup() {
        if (!visible || isDestroyed()) return;
        if (link == null && peer != null && granted() && !requesting) refresh();
        ui.postDelayed(this::monitorSetup, 2500);
    }
    private void toggle() {
        reason = null;
        if (link != null) { disarm(false); refresh(); return; }
        String error = check();
        if (error != null) { refresh(); note(error, ALERT); return; }
        ChatAssistant.active.resets.watch(this);
        startPrimary();
    }
    private void startPrimary() {
        frame.setKeepScreenOn(true);
        image.setImageDrawable(null); hint.setVisibility(View.VISIBLE);
        link = new Link(adapter, peer, this);
        refresh(); note("Подключаю Bluetooth…", SUB);
        link.start();
    }
    @Override public void opened() {
        primaryReady = true;
        checkReady();
    }
    void checkReady() {
        ChatAssistant service = ChatAssistant.active;
        if (service == null || !visible) return;
        if (link != null && primaryReady && service.resets.listening()) {
            if (!armed) note("Жду команду «Сделать фото». Оставьте экран открытым.", MINT);
            armed = true;
        }
        if (armed || link == null) service.resets.ready(this,armed);
    }
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) checkReady();
    }
    void restartCycle() {
        clearCycle(false);
        reason = null;
        String error = check();
        if (error == null) startPrimary();
        else {
            refresh();
            note(error, ALERT);
            checkReady();
        }
    }
    @Override public void failed() {
        disarm(false); reload();
        note("Связь прервана. Проверьте Bluetooth.", ALERT);
    }
    @Override public void command(Wire wire, CompletableFuture<Integer> answer) {
        if (wire.operation == Wire.RESET || !armed || !unlocked() || !hasWindowFocus() ||
                ChatAssistant.active == null || !ChatAssistant.active.resets.listening()) { answer.complete(Wire.NOT_READY); return; }
        if (camera != null) { answer.complete(Wire.BUSY); return; }
        if (wire.operation == Wire.CAPTURE) {
            capture(wire,answer);
            return;
        }
        ChatAssistant assistant = ChatAssistant.active;
        if (!AudioGuard.headphones(this)) { answer.complete(Wire.AUDIO_ERROR); return; }
        if (assistant == null || !available()) { answer.complete(Wire.NOT_READY); return; }
        Photo photo = slot.take(wire.ticket);
        if (photo == null) { answer.complete(Wire.INVALID); return; }
        try {
            boolean direct = supportsShare();
            Intent intent = direct ? share(photo.uri) : launchChat();
            if (intent == null) throw new ActivityNotFoundException();
            assistant.begin(answer, direct, photo.filename, photo.uri);
            try {
                startActivity(intent);
            } catch (ActivityNotFoundException | SecurityException rejected) {
                Intent fallback = launchChat();
                if (!direct || fallback == null) throw rejected;
                assistant.useLauncher();
                startActivity(fallback);
            }
            disarm(true);
        } catch (RuntimeException e) {
            answer.complete(Wire.CHAT_ERROR);
            assistant.stop("Не удалось передать фото в DeepSeek.");
            note("Ошибка передачи в DeepSeek.", ALERT);
        }
    }
    void capture(Wire wire, CompletableFuture<Integer> answer) {
        pendingShot = answer;
        slot.reset(); image.setImageDrawable(null); hint.setVisibility(View.GONE);
        preview.setVisibility(View.VISIBLE); note("Снимаю задней камерой…", BLUE);
        camera = new RearCamera(this,preview,disk);
        String filename = camera.filename;
        camera.start((uri, thumb) -> {
            camera = null;
            pendingShot = null;
            preview.setVisibility(View.INVISIBLE);
            if (uri == null) {
                hint.setVisibility(View.VISIBLE); note("Не удалось сделать снимок.", ALERT);
                answer.complete(Wire.CAMERA_ERROR); return;
            }
            image.setImageBitmap(thumb);
            slot.save(wire.ticket,new Photo(uri,filename));
            note("Сохранено в Pictures/Remote. Жду вторую команду.", MINT);
            answer.complete(Wire.SAVED);
        });
    }
    private void disarm(boolean replying) {
        ChatAssistant service = ChatAssistant.active;
        if (service != null) service.resets.leave(this,replying);
        clearCycle(replying);
    }
    void clearCycle(boolean replying) {
        armed = primaryReady = false;
        if (link != null) link.shutdown(replying);
        link = null;
        if (camera != null) { camera.cancel(); camera = null; }
        if (pendingShot != null) {
            pendingShot.complete(Wire.NOT_READY);
            pendingShot = null;
        }
        slot.reset();
        frame.setKeepScreenOn(false);
        preview.setVisibility(View.INVISIBLE);
        image.setImageDrawable(null);
        hint.setVisibility(View.VISIBLE);
        if (page.getParent() instanceof ScrollView) ((ScrollView)page.getParent()).scrollTo(0,0);
    }
    @Override protected void onResume() {
        ChatAssistant service = ChatAssistant.active;
        if (service != null && service.running()) service.stop("Озвучка остановлена.");
        reason = ChatAssistant.lastStatus;
        ChatAssistant.lastStatus = null;
        super.onResume();
        if (service != null) service.resets.resumed(this);
        ui.postDelayed(this::monitorSetup, 600);
    }
    @Override protected void onPause() { ui.removeCallbacksAndMessages(null); disarm(false); super.onPause(); }
    @Override protected void onDestroy() { disk.shutdownNow(); super.onDestroy(); }
}
