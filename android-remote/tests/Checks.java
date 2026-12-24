package io.igseek.remote;

import java.io.*;
import java.util.UUID;
import static io.igseek.remote.ChatFlow.Action.*;
import static io.igseek.remote.Labels.Kind.REMOVE;
import static io.igseek.remote.Labels.Kind.OTHER;
import static io.igseek.remote.Labels.Kind.READ;
import static io.igseek.remote.Labels.Kind.COPY;

public final class Checks {
    private static int checks;
    private static void check(boolean test) {
        if (!test) throw new AssertionError("Check " + (checks+1) + " failed");
        checks++;
    }
    private static void invalid(byte[] frame) {
        try {
            Wire.read(new ByteArrayInputStream(frame));
            throw new AssertionError("Bad command accepted");
        } catch (IOException expected) { checks++; }
    }
    private static void wire() throws Exception {
        UUID id = UUID.randomUUID();
        for (int op : new int[]{Wire.CAPTURE,Wire.SOLVE}) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            new Wire(op,id).write(out);
            byte[] data = out.toByteArray();
            check(data.length == 21);
            Wire request = Wire.read(new ByteArrayInputStream(data));
            check(request.operation == op && request.ticket.equals(id));
            invalid(java.util.Arrays.copyOf(data,20));
            data[4] = 8; invalid(data);
            data[0] = 0; invalid(data);
        }
        Wire.Slot<String> slot = new Wire.Slot<>();
        check(slot.take(id) == null);
        slot.save(id,"a"); check(slot.take(UUID.randomUUID()) == null);
        check("a".equals(slot.take(id))); check(slot.take(id) == null);
        slot.save(id,"a"); slot.reset(); check(slot.take(id) == null);
        slot.save(id,"a"); slot.save(UUID.randomUUID(),"b"); check(slot.take(id) == null);
    }
    private static void ui() {
        check(Labels.kind("УДАЛИТЬ ИЗОБРАЖЕНИЕ") == REMOVE);
        check(Labels.kind("Remove attachment") == REMOVE);
        check(Labels.kind("Send message") == Labels.Kind.SEND);
        check(Labels.kind("Отправить ссылку") == OTHER);
        check(Labels.kind("Read aloud") == READ);
        check(Labels.kind("Копировать") == COPY);
        ChatFlow f = new ChatFlow(0);
        ChatFlow.Screen s = new ChatFlow.Screen();
        check(f.step(null,1200) == WAIT);
        s.editor = true; s.send = true;
        check(f.step(s,1300) == WAIT);
        s.attachments = 2; check(f.step(s,1500) == WAIT);
        s.attachments = 1; s.prior = true; check(f.step(s,1600) == WAIT);
        s.prior = false; s.copy = true; check(f.step(s,1700) == WAIT);
        s.copy = false;
        check(f.step(s,2000) == FILL); check(f.step(s,2050) == WAIT);
        s.draft = "реши"; s.send = false; check(f.step(s,2200) == WAIT);
        s.send = true; check(f.step(s,2500) == ChatFlow.Action.SEND);
        check(f.step(s,2600) == WAIT);
        s.attachments = 0; s.draft = ""; s.read = true;
        check(f.step(s,3000) == WAIT); check(f.step(s,6000) == WAIT);
        s.generating = s.prompt = true; check(f.step(s,6500) == WAIT);
        s.generating = false; s.answer = "123";
        check(f.step(s,8000) == WAIT); s.answer = "12345";
        check(f.step(s,9800) == WAIT); check(f.step(s,11700) == WAIT);
        check(f.step(s,12000) == NATIVE); check(f.step(s,13000) == WAIT);
        f = new ChatFlow(0); check(f.step(null,31000) == FAIL);
        s = new ChatFlow.Screen(); s.editor = s.send = true; s.attachments = 1;
        s.draft = "старое сообщение";
        check(new ChatFlow(0).step(s,2100) == FAIL);
        s.draft = "реши";
        f = new ChatFlow(0);
        check(f.step(s,1200) == ChatFlow.Action.SEND);
        s.attachments = 0; s.draft = ""; s.copy = true; s.prompt = true;
        check(f.step(s,2500) == WAIT);
        s.answer = "42"; check(f.step(s,2700) == WAIT);
        check(f.step(s,5000) == LOCAL);
        ChatFlow.Repeat repeat = new ChatFlow.Repeat();
        repeat.started(100);
        check(!repeat.due(60099,false)); check(!repeat.due(60100,true));
        check(repeat.due(60100,false)); check(repeat.due(85000,false));
        String text = "1234567📷 фотография и длинный ответ.";
        StringBuilder all = new StringBuilder();
        for (int p = 0; p < text.length();) {
            int end = ChatFlow.chunk(text,p,8);
            check(end > p && end <= p+8 && !Character.isHighSurrogate(text.charAt(end-1)));
            all.append(text,p,end); p=end;
        }
        check(all.toString().equals(text));
    }
    public static void main(String[] args) throws Exception {
        wire(); ui(); System.out.println("Passed " + checks + " checks");
    }
}
