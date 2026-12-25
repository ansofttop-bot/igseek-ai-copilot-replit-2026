package io.igseek.remote;

import android.bluetooth.*;
import android.os.*;
import java.io.*;
import java.util.concurrent.*;
import java.util.UUID;

/** Server lifetime is tied to one explicit foreground session. */
final class Link {
    interface Listener {
        void opened();
        void command(Wire request, CompletableFuture<Integer> answer);
        void failed();
    }

    private final BluetoothAdapter adapter;
    private final String allowed;
    private final UUID service;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile BluetoothServerSocket server;
    private volatile BluetoothSocket client;
    private volatile CompletableFuture<Integer> waiting;
    private volatile boolean stopped;
    private volatile boolean handedOff;

    Link(BluetoothAdapter adapter, BluetoothDevice peer, Listener listener) {
        this(adapter, peer, listener, Wire.SERVICE);
    }
    Link(BluetoothAdapter adapter, BluetoothDevice peer, Listener listener, UUID service) {
        this.service = service;
        this.adapter = adapter;
        allowed = peer.getAddress();
        this.listener = listener;
    }
    void start() { new Thread(this::listen,"remote-rfcomm").start(); }
    void shutdown(boolean finishReply) {
        handedOff = finishReply;
        stopped = true;
        close(server);
        if (!finishReply) {
            CompletableFuture<Integer> old = waiting;
            if (old != null) old.complete(Wire.NOT_READY);
            close(client);
        }
    }
    private static void close(Closeable c) {
        if (c != null) try { c.close(); } catch (IOException ignored) {}
    }
    private void listen() {
        try (BluetoothServerSocket socket = adapter.listenUsingRfcommWithServiceRecord(service.equals(Wire.RESET_SERVICE) ? "Remote Reset" : "Remote", service)) {
            server = socket;
            main.post(() -> { if (!stopped) listener.opened(); });
            while (!stopped) {
                try (BluetoothSocket s = socket.accept()) {
                    client = s;
                    BluetoothDevice d = s.getRemoteDevice();
                    if (stopped || !allowed.equals(d.getAddress()) || d.getBondState() != BluetoothDevice.BOND_BONDED)
                        continue;
                    reply(s);
                } finally { client = null; }
            }
        } catch (IOException | SecurityException e) {
            main.post(() -> { if (!stopped) listener.failed(); });
        } finally { server = null; }
    }
    private void reply(BluetoothSocket s) {
        Runnable expire = () -> close(s);
        main.postDelayed(expire, 4000);
        CompletableFuture<Integer> result = new CompletableFuture<>();
        waiting = result;
        try {
            Wire wire = Wire.read(s.getInputStream());
            main.removeCallbacks(expire);
            if (!wire.service().equals(service)) return;
            main.post(() -> {
                if (!stopped && !result.isDone()) listener.command(wire, result);
                else result.complete(Wire.NOT_READY);
            });
            // RESET is served by an independent listener and completes the pending receipt.
            int code = wire.operation == Wire.SOLVE ? result.get() : result.get(37, TimeUnit.SECONDS);
            if (!stopped || handedOff) {
                s.getOutputStream().write(code);
                s.getOutputStream().flush();
            }
        } catch (IOException | ExecutionException | TimeoutException ignored) {
            result.cancel(false);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally { waiting = null; main.removeCallbacks(expire); }
    }
}
