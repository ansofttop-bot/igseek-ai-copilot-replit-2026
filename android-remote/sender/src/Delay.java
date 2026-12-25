package io.igseek.remote;

import java.util.Locale;
import java.util.UUID;

/** A single local countdown tied to the selected phone and the original shot. */
final class Delay {
    final int operation;
    private final String address;
    private final UUID ticket;
    private final long deadline;
    private boolean ended;

    Delay(int operation, String address, UUID ticket, int seconds, long now) {
        if (seconds < 1 || seconds > 3599 || address == null ||
            (operation != Wire.CAPTURE && operation != Wire.SOLVE) ||
            (operation == Wire.SOLVE && ticket == null)) throw new IllegalArgumentException();
        this.operation = operation;
        this.address = address;
        this.ticket = ticket;
        deadline = now + seconds * 1000L;
    }
    long remaining(long now) { return Math.max(0,deadline-now); }
    static String clock(long millis) {
        long seconds = (millis+999)/1000;
        return String.format(Locale.ROOT,"%02d:%02d",seconds/60,seconds%60);
    }
    void cancel() { ended = true; }
    boolean take(long now, String phone, UUID photo) {
        if (ended || remaining(now) > 0) return false;
        ended = true;
        return address.equals(phone) && (operation != Wire.SOLVE || ticket.equals(photo));
    }
}
