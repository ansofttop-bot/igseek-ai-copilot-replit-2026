package io.igseek.remote;

import android.app.KeyguardManager;
import android.content.Intent;
import android.os.*;
import java.util.concurrent.CompletableFuture;

/**
 * Owned by the enabled accessibility service. Only an explicit local start enables
 * this listener. It accepts RESET from the same bonded phone, never camera commands.
 * All state transitions run on the main looper.
 */
final class ResetChannel implements Link.Listener {
    private final ChatAssistant service;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Receiver foreground;
    private Link link;
    private String address;
    private boolean listening;
    private CompletableFuture<Integer> pending;
    private final Runnable timeout = () -> {
        finish(Wire.NOT_READY);
        if (foreground == null) close();
    };

    ResetChannel(ChatAssistant service) { this.service = service; }

    void watch(Receiver receiver) {
        if (link != null) {
            if (foreground == receiver && receiver.peer.getAddress().equals(address)) return;
            close();
        }
        foreground = receiver;
        address = receiver.peer.getAddress();
        link = new Link(receiver.adapter, receiver.peer, this, Wire.RESET_SERVICE);
        link.start();
    }

    /** During handoff keep only the service's reset socket, not the Activity. */
    void leave(Receiver receiver, boolean toChat) {
        if (foreground != receiver) return;
        foreground = null;
        if (!toChat) close();
    }

    void close() {
        handler.removeCallbacksAndMessages(null);
        boolean replying = pending != null;
        finish(Wire.NOT_READY);
        if (link != null) link.shutdown(replying);
        foreground = null;
        address = null;
        link = null;
        listening = false;
    }

    private boolean unlocked() {
        return !service.getSystemService(KeyguardManager.class).isKeyguardLocked() &&
            service.getSystemService(PowerManager.class).isInteractive();
    }

    @Override public void opened() {
        listening = true;
        if (foreground != null) foreground.checkReady();
    }
    boolean listening() { return listening; }

    @Override public void failed() {
        Receiver receiver = foreground;
        close();
        if (receiver != null) receiver.failed();
    }

    @Override public void command(Wire request, CompletableFuture<Integer> result) {
        if (request.operation != Wire.RESET || !listening || !unlocked()) {
            result.complete(Wire.NOT_READY); return;
        }
        if (pending != null) { result.complete(Wire.BUSY); return; }
        pending = result;
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(timeout, 8500);
        service.stop("Цикл сброшен.");
        ChatAssistant.lastStatus = null;
        if (foreground != null) {
            foreground.restartCycle();
            return;
        }
        try {
            service.startActivity(home(service));
        } catch (RuntimeException blocked) {
            finish(Wire.NOT_READY);
            close();
        }
    }

    static Intent home(android.content.Context context) {
        return new Intent(context, Receiver.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    /** An external Intent by itself can never arm the camera. */
    void resumed(Receiver receiver) {
        if (pending == null || pending.isDone() || receiver.peer == null ||
                !receiver.peer.getAddress().equals(address) || !unlocked()) {
            close();
            return;
        }
        foreground = receiver;
        receiver.restartCycle();
    }

    void ready(Receiver receiver, boolean armed) {
        if (foreground == receiver && receiver.hasWindowFocus() && receiver.visible && unlocked())
            finish(armed ? Wire.RESET_DONE : Wire.RESET_IDLE);
    }

    private void finish(int code) {
        handler.removeCallbacks(timeout);
        if (pending != null) pending.complete(code);
        pending = null;
    }

    /** Give the operator a chance to reset after an upload or speech error. */
    void afterError() {
        if (link != null && pending == null && foreground == null) {
            if (unlocked()) handler.postDelayed(this::close, 300000);
            else close();
        }
    }
}
