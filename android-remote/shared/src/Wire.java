package io.igseek.remote;

import java.io.*;
import java.util.UUID;

/** One authenticated RFCOMM connection = one fixed-size request and a one-byte status. */
final class Wire {
    static final UUID SERVICE = UUID.fromString("c7d7a24a-921b-4743-9551-d7d85a45f7b2");
    // A separate RFCOMM channel stays responsive while the first is awaiting a reply.
    static final UUID RESET_SERVICE = UUID.fromString("7097b0ec-633c-438f-a3ae-36fc819012d8");
    static final int CAPTURE = 1, SOLVE = 2, RESET = 3;
    static final int SAVED = 10, SUBMITTED = 11, INVALID = 12, BUSY = 13,
        CAMERA_ERROR = 14, NOT_READY = 15, CHAT_ERROR = 16, AUDIO_ERROR = 17, RESET_DONE = 18, RESET_IDLE = 19;
    private static final int VERSION = 0x524D5401;
    final int operation;
    final UUID ticket;

    Wire(int operation, UUID ticket) {
        this.operation = operation;
        this.ticket = ticket;
    }

    UUID service() { return operation == RESET ? RESET_SERVICE : SERVICE; }

    void write(OutputStream stream) throws IOException {
        DataOutputStream out = new DataOutputStream(stream);
        out.writeInt(VERSION);
        out.writeByte(operation);
        out.writeLong(ticket.getMostSignificantBits());
        out.writeLong(ticket.getLeastSignificantBits());
        out.flush();
    }

    static Wire read(InputStream stream) throws IOException {
        DataInputStream in = new DataInputStream(stream);
        if (in.readInt() != VERSION) throw new IOException("Unknown protocol");
        int op = in.readUnsignedByte();
        if (op != CAPTURE && op != SOLVE && op != RESET) throw new IOException("Unknown command");
        return new Wire(op, new UUID(in.readLong(), in.readLong()));
    }

    // Only the most recent successfully stored photo can be consumed, exactly once.
    static final class Slot<T> {
        private UUID id;
        private T value;
        void save(UUID id, T value) { this.id = id; this.value = value; }
        void reset() { save(null, null); }
        T take(UUID requested) {
            if (id == null || !id.equals(requested)) return null;
            T item = value;
            reset();
            return item;
        }
    }
}
