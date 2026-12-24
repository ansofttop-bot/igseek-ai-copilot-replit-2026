package io.igseek.remote;

import android.bluetooth.*;
import android.os.*;
import android.widget.Button;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.*;

public final class Sender extends Panel {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private UUID ticket;
    private String paired;
    private Button capture, solve;
    private volatile BluetoothSocket current;
    private boolean busy;
    private String message = "Включите приём на телефоне №2.";
    private int color = SUB;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        panel("Пульт", "ТЕЛЕФОН  01", MINT);
        label("01     ЗАДНЯЯ КАМЕРА", 12, SUB, 24).setLetterSpacing(.1f);
        capture = button("Сделать фото", MINT, BG, 98, 9, () -> send(Wire.CAPTURE));
        label("02     ЗАПРОС  «РЕШИ»", 12, SUB, 27).setLetterSpacing(.1f);
        solve = button("Открыть ChatGPT", BLUE, BG, 98, 9, () -> send(Wire.SOLVE));
        label("Фото и ответ остаются на телефоне №2. Пульт получает только статус команды.", 14, SUB, 28);
        if (state != null && state.getString("ticket") != null) {
            ticket = UUID.fromString(state.getString("ticket"));
            paired = state.getString("address");
            message = "Снимок готов. Нажмите «Открыть ChatGPT».";
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (ticket != null && !busy) {
            state.putString("ticket", ticket.toString()); state.putString("address", paired);
        }
    }
    @Override void changedPeer() { ticket = null; message = "Включите приём на телефоне №2."; color = SUB; }
    @Override void refresh() {
        boolean ready = !busy && peer != null && bluetoothReady();
        if (ticket != null && (peer == null || !peer.getAddress().equals(paired))) changedPeer();
        enable(choose, !busy); enable(capture, ready); enable(solve, ready && ticket != null);
        if (peer != null) note(message, color);
    }
    private void send(int op) {
        if (busy || (op == Wire.SOLVE && ticket == null)) return;
        if (!bluetoothReady() || peer == null) { reload(); return; }
        busy = true;
        boolean photo = op == Wire.CAPTURE;
        BluetoothDevice target = peer;
        Wire request = new Wire(op, photo ? UUID.randomUUID() : ticket);
        ticket = null;
        message = photo ? "Телефон №2 делает снимок…" : "Жду отправки запроса в ChatGPT…";
        color = SUB; refresh();
        worker.execute(() -> {
            int result = -1;
            try (BluetoothSocket s = target.createRfcommSocketToServiceRecord(Wire.SERVICE)) {
                current = s;
                Runnable timeout = () -> close(s);
                ui.postDelayed(timeout, photo ? 28000 : 48000);
                try {
                    if (Thread.currentThread().isInterrupted()) return;
                    s.connect(); request.write(s.getOutputStream());
                    result = s.getInputStream().read();
                } finally { ui.removeCallbacks(timeout); }
            } catch (IOException | SecurityException ignored) {
                // A missing acknowledgement must never result in an automatic second press.
            } finally { current = null; }
            int reply = result;
            ui.post(() -> {
                if (isDestroyed()) return;
                busy = false; color = ALERT;
                if (photo && reply == Wire.SAVED) {
                    ticket = request.ticket; paired = target.getAddress();
                    message = "Фото сохранено. Нажмите «Открыть ChatGPT»."; color = MINT;
                } else if (!photo && reply == Wire.SUBMITTED) {
                    message = "Нажата отправка. Ответ прозвучит на телефоне №2."; color = MINT;
                } else if (reply == Wire.CAMERA_ERROR) message = "Не удалось сделать снимок. Проверьте телефон №2.";
                else if (reply == Wire.INVALID) message = "Снимок устарел. Сделайте новый.";
                else if (reply == Wire.CHAT_ERROR) message = "Отправка не подтверждена. Проверьте ChatGPT на телефоне №2.";
                else if (reply == Wire.AUDIO_ERROR) message = "Проверьте наушники на телефоне №2.";
                else if (reply == Wire.NOT_READY || reply == Wire.BUSY) message = "Подготовьте приёмник и включите приём.";
                else message = "Нет подтверждения. Проверьте приёмник перед повтором.";
                refresh();
            });
        });
    }
    private void close(BluetoothSocket s) { if (s != null) try { s.close(); } catch (IOException ignored) {} }
    @Override protected void onDestroy() { worker.shutdownNow(); close(current); super.onDestroy(); }
}
