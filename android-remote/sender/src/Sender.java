package io.igseek.remote;

import android.bluetooth.*;
import android.os.*;
import android.view.*;
import android.widget.Button;
import android.widget.LinearLayout;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.*;

public final class Sender extends Panel {
    private final ExecutorService worker = Executors.newFixedThreadPool(2);
    private UUID ticket;
    private String paired;
    private Button capture, solve, reset;
    private Delay delay;
    private android.app.AlertDialog dialog;
    private final Runnable tick = this::updateTimer;
    // Identity of this attempt also guards UI callbacks already queued on the main thread.
    private volatile Attempt current;
    private static final class Attempt {
        final Wire request;
        volatile BluetoothSocket socket;
        Attempt(Wire request) { this.request = request; }
        void close() {
            BluetoothSocket s = socket;
            if (s != null) try { s.close(); } catch (IOException ignored) {}
        }
    }
    private String message = "Включите приём на телефоне №2.";
    private int color = SUB;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        panel("Пульт", "ТЕЛЕФОН  01", MINT);
        boolean small = getResources().getConfiguration().screenHeightDp < 680;
        label("01     ЗАДНЯЯ КАМЕРА", 12, SUB, small ? 12 : 24).setLetterSpacing(.1f);
        capture = button("Сделать фото", MINT, BG, small ? 80 : 98, 9, () -> send(Wire.CAPTURE));
        label("02     РЕШЕНИЕ ПО ФОТО", 12, SUB, small ? 14 : 27).setLetterSpacing(.1f);
        solve = button("Открыть DeepSeek", BLUE, BG, small ? 80 : 98, 9, () -> send(Wire.SOLVE));
        capture.setOnLongClickListener(v -> timer(Wire.CAPTURE));
        solve.setOnLongClickListener(v -> timer(Wire.SOLVE));
        reset = button("Сбросить цикл", SURFACE, SUB, 48, 16, () -> send(Wire.RESET));
        reset.setTextSize(15);
        reset.setMinWidth(dp(176));
        LinearLayout.LayoutParams placement = (LinearLayout.LayoutParams) reset.getLayoutParams();
        placement.width = ViewGroup.LayoutParams.WRAP_CONTENT;
        placement.gravity = Gravity.CENTER_HORIZONTAL;
        reset.setLayoutParams(placement);
        label("Удерживайте «Сделать фото» или «Открыть DeepSeek», чтобы поставить таймер.", 14, SUB, 18);
        if (state != null && state.getString("ticket") != null) {
            ticket = UUID.fromString(state.getString("ticket"));
            paired = state.getString("address");
            message = "Снимок готов. Нажмите «Открыть DeepSeek».";
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (ticket != null && current == null) {
            state.putString("ticket", ticket.toString()); state.putString("address", paired);
        }
    }
    private boolean timer(int op) {
        if (delay != null || current != null || peer == null || !bluetoothReady() ||
                (op == Wire.SOLVE && ticket == null)) return true;
        dialog = TimerDialog.show(this,op, seconds -> {
            if (!visible || peer == null || !bluetoothReady() || current != null ||
                    (op == Wire.SOLVE && ticket == null)) { reload(); return; }
            delay = new Delay(op,peer.getAddress(),ticket,seconds,SystemClock.elapsedRealtime());
            page.setKeepScreenOn(true);
            updateTimer();
        });
        return true;
    }
    private void updateTimer() {
        Delay task = delay;
        if (task == null) return;
        long now = SystemClock.elapsedRealtime();
        long left = task.remaining(now);
        if (!visible || peer == null || !bluetoothReady()) {
            cancelTimer();
            reload();
            return;
        }
        if (left == 0) {
            boolean valid = task.take(now,peer.getAddress(),ticket);
            cancelTimer();
            if (valid) send(task.operation);
            return;
        }
        boolean photo = task.operation == Wire.CAPTURE;
        message = photo ? "Таймер фото. Нажмите ещё раз для отмены." :
            "Таймер запроса. Нажмите ещё раз для отмены.";
        color = photo ? MINT : BLUE;
        (photo ? capture : solve).setText(Delay.clock(left) + "   ·   Отменить");
        refresh();
        ui.postDelayed(tick, (left-1)%1000+1);
    }
    private void cancelTimer() {
        if (delay == null) return;
        delay.cancel();
        delay = null;
        ui.removeCallbacks(tick);
        page.setKeepScreenOn(false);
        capture.setText("Сделать фото");
        solve.setText("Открыть DeepSeek");
        message = ticket == null ? "Таймер отменён." : "Таймер отменён. Фото готово к отправке.";
        color = SUB;
        refresh();
    }
    @Override protected void onPause() {
        if (dialog != null) { dialog.dismiss(); dialog = null; }
        cancelTimer();
        super.onPause();
    }
    @Override void changedPeer() { ticket = null; message = "Включите приём на телефоне №2."; color = SUB; }
    @Override void refresh() {
        boolean busy = current != null;
        boolean connected = peer != null && bluetoothReady();
        boolean ready = !busy && connected;
        enable(reset, connected && (!busy || current.request.operation != Wire.RESET));
        if (ticket != null && (peer == null || !peer.getAddress().equals(paired))) changedPeer();
        enable(choose, !busy && delay == null);
        enable(capture, ready && (delay == null || delay.operation == Wire.CAPTURE));
        enable(solve, ready && ticket != null && (delay == null || delay.operation == Wire.SOLVE));
        if (peer != null) note(message, color);
    }
    private void send(int op) {
        boolean resetting = op == Wire.RESET;
        if (delay != null) {
            cancelTimer();
            if (!resetting) return;
        }
        Attempt old = current;
        if (old != null && (!resetting || old.request.operation == Wire.RESET)) return;
        if (op == Wire.SOLVE && ticket == null) return;
        if (!bluetoothReady() || peer == null) { reload(); return; }
        boolean photo = op == Wire.CAPTURE;
        BluetoothDevice target = peer;
        Wire request = new Wire(op, op == Wire.SOLVE ? ticket : UUID.randomUUID());
        Attempt attempt = new Attempt(request);
        current = attempt;
        ticket = null;
        message = resetting ? "Возвращаю приёмник на главный экран…" :
            photo ? "Телефон №2 делает снимок…" : "Жду отправки в DeepSeek. Для отмены нажмите «Сбросить цикл».";
        color = SUB; refresh();
        worker.execute(() -> {
            if (old != null) old.close();
            if (current != attempt) return;
            int result = -1;
            try (BluetoothSocket s = target.createRfcommSocketToServiceRecord(request.service())) {
                attempt.socket = s;
                Runnable timeout = attempt::close;
                ui.postDelayed(timeout, resetting ? 22000 : photo ? 28000 : 48000);
                try {
                    if (current != attempt) return;
                    s.connect();
                    if (current != attempt) return;
                    request.write(s.getOutputStream());
                    // Limit connection setup, never the upload on the other phone.
                    if (op == Wire.SOLVE) ui.removeCallbacks(timeout);
                    result = s.getInputStream().read();
                } finally { ui.removeCallbacks(timeout); }
            } catch (IOException | SecurityException ignored) {
                // A missing acknowledgement must never result in an automatic second press.
            } finally { attempt.socket = null; }
            int reply = result;
            ui.post(() -> {
                if (isDestroyed() || current != attempt) return;
                current = null; color = ALERT;
                if (resetting) {
                    if (reply == Wire.RESET_DONE) {
                        message = "Цикл сброшен. Можно сделать новое фото."; color = MINT;
                    } else if (reply == Wire.RESET_IDLE) {
                        message = "Цикл сброшен. Проверьте настройки приёмника.";
                    } else message = "Сброс не подтверждён. Проверьте приёмник и разблокируйте телефон №2.";
                } else if (photo && reply == Wire.SAVED) {
                    ticket = request.ticket; paired = target.getAddress();
                    message = "Фото сохранено. Нажмите «Открыть DeepSeek»."; color = MINT;
                } else if (op == Wire.SOLVE && reply == Wire.SUBMITTED) {
                    message = "Нажата отправка. Для нового фото нажмите «Сбросить цикл»."; color = MINT;
                } else if (reply == Wire.CAMERA_ERROR) message = "Не удалось сделать снимок. Проверьте телефон №2.";
                else if (reply == Wire.INVALID) message = "Снимок устарел. Сделайте новый.";
                else if (reply == Wire.CHAT_ERROR) message = "Отправка не подтверждена. Проверьте DeepSeek на телефоне №2.";
                else if (reply == Wire.AUDIO_ERROR) message = "Проверьте наушники на телефоне №2.";
                else if (reply == Wire.NOT_READY || reply == Wire.BUSY) message = "Подготовьте приёмник и включите приём.";
                else message = "Нет подтверждения. Проверьте приёмник перед повтором.";
                refresh();
            });
        });
    }
    @Override protected void onDestroy() {
        Attempt pending = current;
        current = null;
        worker.shutdownNow();
        if (pending != null) pending.close();
        super.onDestroy();
    }
}
