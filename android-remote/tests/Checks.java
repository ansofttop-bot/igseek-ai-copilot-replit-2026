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
        for (int op : new int[]{Wire.CAPTURE,Wire.SOLVE,Wire.RESET}) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            new Wire(op,id).write(out);
            byte[] data = out.toByteArray();
            check(data.length == 21);
            Wire request = Wire.read(new ByteArrayInputStream(data));
            check(request.operation == op && request.ticket.equals(id));
            check(request.service().equals(op == Wire.RESET ? Wire.RESET_SERVICE : Wire.SERVICE));
            check(!Wire.RESET_SERVICE.equals(Wire.SERVICE));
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
        s.attachments = 2; check(new ChatFlow(0).step(s,1500) == FAIL);
        s.attachments = 1; s.prior = true; check(f.step(s,1600) == WAIT);
        s.prior = false; s.copy = true; check(f.step(s,1700) == WAIT);
        s.copy = false;
        check(f.step(s,2000) == FILL); check(f.step(s,2050) == WAIT);
        s.draft = ChatFlow.PROMPT; s.send = false; check(f.step(s,2200) == WAIT);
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
        s.draft = ChatFlow.PROMPT;
        f = new ChatFlow(0);
        check(f.step(s,1200) == ChatFlow.Action.SEND);
        s.attachments = 0; s.draft = ""; s.copy = true; s.prompt = true;
        check(f.step(s,2500) == WAIT);
        s.answer = "42"; check(f.step(s,2700) == WAIT);
        check(f.step(s,5000) == LOCAL);
        String name="Remote_0123456789abcdef.jpg";
        check(Labels.thumbnail("Attached image",name));
        check(Labels.thumbnail(name + ", JPEG",name));
        check(!Labels.thumbnail("different.jpg",name));
        check(ChatFlow.PROMPT.equals("Реши упражнения на фотографии. Используй ТОЛЬКО обычный текст без сложных оформлений. Если в задаче несколько действий, распиши поочерёдно. При этом не создавай гигантский текст."));
        check(Labels.prompt("Вы сказали:\n" + ChatFlow.PROMPT));
        check(Labels.prompt("You: " + ChatFlow.PROMPT.replace("обычный текст","обычный\nтекст")));
        check(!Labels.prompt("реши"));
        check(!Labels.prompt(ChatFlow.PROMPT + " ещё"));
        check(!Labels.prompt(ChatFlow.PROMPT.substring(0,55)));
        check(Labels.kind("Зачитать вслух")==READ);
        check(Labels.kind("Send message button")==Labels.Kind.SEND);
        f = new ChatFlow(0,true,name);
        s = new ChatFlow.Screen();
        s.editor=s.send=s.add=true; s.draft=ChatFlow.PROMPT;
        check(f.step(s,5000)==WAIT);
        s.attachments=1;
        check(f.step(s,5100)==ChatFlow.Action.SEND);
        check(f.step(s,5500)==WAIT);
        check(f.step(s,17600)==WAIT);
        check(f.step(s,19000)==WAIT);
        f = new ChatFlow(0,true,name);
        check(f.step(s,1200)==ChatFlow.Action.SEND);
        s.attachments=0; s.draft=""; s.prompt=true; s.prior=true; s.answer="42";
        check(f.step(s,1900)==WAIT);
        check(f.step(s,4000)==LOCAL);
        f = new ChatFlow(0,true,name);
        s = new ChatFlow.Screen();
        s.editor=s.send=true; s.draft=ChatFlow.PROMPT;
        check(f.step(s,1000)==WAIT);
        s.uploading=true;
        check(f.step(s,3100)==WAIT);
        s.uploading=false;
        check(f.step(s,4200)==WAIT);
        check(f.step(s,6199)==WAIT);
        check(f.step(s,6200)==ChatFlow.Action.SEND);
        check(f.step(s,7200)==WAIT && !f.accepted());
        s.draft=""; s.generating=true;
        check(f.step(s,7900)==WAIT && f.accepted());
        s.draft=ChatFlow.PROMPT; s.generating=false;
        f=new ChatFlow(0,false,name);
        check(f.step(s,1000)==WAIT && f.step(s,4000)==WAIT);
        s.prior=true;
        f=new ChatFlow(0,true,name);
        check(f.step(s,1000)==WAIT && f.step(s,4000)==WAIT);
        check(Labels.kind("Прокрутить вниз")==Labels.Kind.BOTTOM);
        check(Labels.kind("Scroll to bottom")==Labels.Kind.BOTTOM);
        ChatFlow.Seek search = new ChatFlow.Seek();
        ChatFlow.Screen page = new ChatFlow.Screen();
        page.scrollable = true;
        check(search.next(page,0)==SCROLL);
        check(search.next(page,400)==WAIT);
        check(search.next(page,700)==SCROLL);
        check(search.next(page,1400)==null);
        page.viewport++;
        check(search.next(page,2200)==SCROLL);
        page.read=true;
        check(search.next(page,2250)==null);
        page.read=false;
        ChatFlow.Repeat paging = new ChatFlow.Repeat();
        paging.started(0);
        check(paging.replay(page,true,134999)==WAIT);
        check(paging.replay(page,true,135000)==SCROLL);
        page.read=true;
        check(paging.replay(page,true,135800)==NATIVE);
        paging.started(135800);
        page.read=false;
        check(paging.replay(page,true,270800)==SCROLL);
        page.generating=true;
        check(search.next(page,5000)==null);
        ChatFlow.Repeat repeat = new ChatFlow.Repeat();
        repeat.started(100);
        check(!repeat.due(135099)); check(repeat.remaining(135099)==1);
        check(repeat.due(135100)); check(repeat.due(165000));
        repeat.started(135100);
        check(!repeat.due(270099));
        check(repeat.due(270100));
        ChatFlow.Screen original = new ChatFlow.Screen();
        original.answer="Ответ 42"; original.read=true;
        repeat.remember(original);
        repeat.started(100);
        check(repeat.replay(original,true,135099)==WAIT);
        check(repeat.replay(original,true,135100)==NATIVE);
        check(repeat.replay(original,false,135100)==LOCAL);
        original.answer="";
        check(repeat.replay(original,true,135100)==LOCAL);
        original.read=false;
        check(repeat.replay(original,true,135100)==LOCAL);
        repeat.started(135100);
        check(repeat.replay(null,false,270100)==LOCAL);
        original.answer="Другая строка";
        check(repeat.replay(original,true,270100)==LOCAL);
        check("Ответ 42".equals(repeat.text()));
        repeat.clear();
        check(repeat.text().isEmpty() && !repeat.due(200000));
        repeat.started(0);
        check(repeat.replay(null,false,135000)==WAIT);
        check(repeat.replay(null,false,150000)==WAIT);
        check(!repeat.due(152999) && repeat.due(153000));
        check(ChatFlow.Repeat.INTERVAL==135000L);
        for (long start=0; start < 1350000; start+=135000) {
            repeat.started(start);
            check(!repeat.due(start+134999));
            check(repeat.due(start+135000));
        }
        page.generating=false; page.read=false;
        repeat.started(0);
        check(!repeat.prepare(page,true,122999));
        check(repeat.prepare(page,true,123000));
        page.read=true;
        check(repeat.replay(page,true,134999)==WAIT);
        check(repeat.replay(page,true,135000)==NATIVE);
        original.prompt=original.reading=true;
        repeat.recover(original);
        original.answer="Изменённый текст";
        repeat.recover(original);
        check("Другая строка".equals(repeat.text()));
        repeat.clear();
        repeat.started(0);
        original.reading=false; original.read=true;
        check(repeat.replay(original,true,135000)==NATIVE);
        check("Изменённый текст".equals(repeat.text()));
        String text = "1234567📷 фотография и длинный ответ.";
        StringBuilder all = new StringBuilder();
        for (int p = 0; p < text.length();) {
            int end = ChatFlow.chunk(text,p,8);
            check(end > p && end <= p+8 && !Character.isHighSurrogate(text.charAt(end-1)));
            all.append(text,p,end); p=end;
        }
        check(all.toString().equals(text));
    }
    private static void routes() {
        String name = "Remote_123456789abcdef0.jpg";
        check(ChatMap.validName(name));
        check(ChatMap.rootTitle(name).equals("Remote 12345678"));
        check(Labels.fileDescription(name + ", JPEG, 3 MB",name));
        check(!Labels.fileDescription("other_" + name,name));
        check(!Labels.fileDescription(name + ".bak",name));
        check(Labels.listView("List view")); check(!Labels.listView("Grid view"));
        check(!ChatMap.validName("../" + name));
        check(!ChatMap.validName("Remote_123.jpg"));
        check(!ChatMap.validName(null));
        check(ChatMap.documents("com.android.documentsui"));
        check(ChatMap.documents("com.google.android.documentsui"));
        check(!ChatMap.documents("com.android.documentsui.fake"));
        check(Labels.kind("Добавить фото и файлы") == Labels.Kind.ADD);
        check("com.deepseek.chat".equals(ChatMap.CHAT));
        check(Labels.kind("Документ")==Labels.Kind.FILES);
        check(Labels.kind("Document")==Labels.Kind.FILES);
        check(Labels.kind("Отправить в DeepSeek")==Labels.Kind.SEND);
        check(Labels.kind("Extracting text…")==Labels.Kind.UPLOADING);
        check(Labels.kind("Не удалось распознать текст")==Labels.Kind.UPLOAD_ERROR);
        check(Labels.kind("Новый диалог")==Labels.Kind.NEW_CHAT);
        check(Labels.thinking("Thinking..."));
        check(!Labels.thinking("DeepThink"));
        check(Labels.responseHeader("DeepSeek:"));
        check(Labels.responseHeader("Thought for 2 seconds"));
        check(Labels.kind("Files…") == Labels.Kind.FILES);
        check(Labels.kind("Photos") == OTHER);
        check(Labels.kind("Удалить все файлы") == OTHER);
        check(Labels.resource("com.deepseek.chat:id/composer_send_button") == Labels.Kind.SEND);
        check(Labels.resource("unrelated:id/send_button") == OTHER);
        ChatFlow f = new ChatFlow(0,true,name);
        ChatFlow.Screen s = new ChatFlow.Screen();
        s.editor=s.files=true;
        ChatFlow directMenu = new ChatFlow(0,false,name);
        check(directMenu.step(s,1300)==OPEN_FILES);
        check(directMenu.map.expectsPicker());
        s.files=false;
        s.editor = s.send = s.add = true;
        check(f.step(s,1100) == WAIT);
        s.uploading = true;
        check(f.step(s,4600) == WAIT);
        s.attachments = 1;
        check(f.step(s,6000) == WAIT);
        s.uploading = false;
        check(f.step(s,6500) == FILL);
        s.draft = ChatFlow.PROMPT;
        check(f.step(s,7000) == SEND);
        check(f.step(s,7800) == WAIT);

        f = new ChatFlow(0,false,name);
        check(f.step(s,1200) == FAIL); // pre-existing attachment
        s.draft = ""; s.attachments = 0;
        f = new ChatFlow(0,false,name);
        s.prior = s.newChat = true;
        check(f.step(s,1200) == NEW_CHAT);
        check(f.step(s,1300) == WAIT);
        s.prior = s.newChat = false;
        check(f.step(s,2800) == OPEN_ADD);
        check(f.step(s,3200) == WAIT);
        s.files = true;
        check(f.step(s,3300) == OPEN_FILES);
        check(f.map.expectsPicker());
        check(f.step(s,3400) == WAIT);
        ChatFlow.Screen picker = new ChatFlow.Screen();
        picker.picker = true;
        check(f.step(picker,3500) == WAIT);
        picker.matches = 1;
        check(f.step(picker,3800) == PICK_FILE);
        check(f.step(picker,4000) == WAIT);
        s.files = false;
        check(f.step(s,4500) == WAIT);
        s.attachments = 1;
        check(f.step(s,5200) == FILL);
        s.draft = ChatFlow.PROMPT; s.send = false;
        check(f.step(s,6000) == WAIT);
        s.send = true;
        check(f.step(s,6600) == SEND);
        check(f.step(s,7200) == WAIT);

        s = new ChatFlow.Screen();
        s.editor = s.add = true;
        f = new ChatFlow(0,true,name);
        check(f.step(s,4400) == WAIT);
        check(f.step(s,4700) == OPEN_ADD);
        s.files = true;
        check(f.step(s,5400) == OPEN_FILES);
        picker.matches = 2;
        check(f.step(picker,6000) == FAIL);
        check(f.step(s,7000) == WAIT);
        f = new ChatFlow(0,false,name);
        check(f.step(s,1700) == OPEN_ADD);
        check(f.step(s,2000) == OPEN_FILES);
        s.attachments = 1; s.send = true; s.draft = ChatFlow.PROMPT;
        check(f.step(s,2600) == WAIT); // returned without exact selection
        check(f.step(s,31000) == FAIL);
        s.ambiguous = true; check(new ChatFlow(0,true,name).step(s,5000) == FAIL);
        s.ambiguous = false; s.uploadError = true;
        check(new ChatFlow(0,true,name).step(s,5000) == FAIL);
        s.uploadError = false; s.draft = "личный черновик"; s.attachments = 0;
        check(new ChatFlow(0,true,name).step(s,5000) == FAIL);
    }
    private static void slowNetwork() {
        String name="Remote_1234567890abcdef.jpg";
        ChatFlow f = new ChatFlow(0,true,name);
        ChatFlow.Screen s = new ChatFlow.Screen();
        s.editor=s.send=s.uploading=true;
        s.draft=ChatFlow.PROMPT;
        check(f.step(s,1000)==WAIT);
        check(f.step(s,48000)==WAIT);
        check(f.step(s,900000)==WAIT);
        s.uploading=false; s.networkWait=true;
        check(f.step(s,3600000)==WAIT);
        s.networkWait=false; s.attachments=1; s.send=false;
        check(f.step(s,7200000)==WAIT);
        s.send=true;
        check(f.step(s,7200100)==SEND);
        check(f.step(s,10800000)==WAIT && !f.accepted());
        s.attachments=0; s.draft=""; s.generating=true; s.prompt=true;
        check(f.step(s,10801000)==WAIT && f.accepted());
        check(f.step(s,14400000)==WAIT);
        s.generating=false; s.read=true; s.answer="42";
        check(f.step(s,14400500)==WAIT);
        check(f.step(s,14402500)==NATIVE);
        check(f.step(s,14405000)==WAIT);
        f=new ChatFlow(0,false,name);
        s=new ChatFlow.Screen(); s.editor=s.add=true;
        check(f.step(s,1500)==OPEN_ADD);
        s.files=true;
        check(f.step(s,2200)==OPEN_FILES);
        s.picker=true; s.matches=1;
        check(f.step(s,2600)==PICK_FILE);
        s.picker=false; s.uploading=true;
        check(f.step(s,600000)==WAIT);
        s.uploading=false; s.attachments=1;
        check(f.step(s,600500)==FILL);
        s.draft=ChatFlow.PROMPT; s.send=true;
        check(f.step(s,600900)==SEND);
        check(Labels.kind("Upload failed")==Labels.Kind.NETWORK_WAIT);
        check(Labels.kind("Нет подключения к интернету")==Labels.Kind.NETWORK_WAIT);
    }
    private static void timers() {
        UUID id = UUID.randomUUID();
        for (int op : new int[]{Wire.CAPTURE,Wire.SOLVE}) {
            Delay task = new Delay(op,"A",id,5,700);
            check(task.remaining(700)==5000);
            check(Delay.clock(task.remaining(701)).equals("00:05"));
            check(!task.take(5699,"A",id));
            check(task.take(5700,"A",id));
            check(!task.take(5800,"A",id));
            task = new Delay(op,"A",id,1,0);
            task.cancel();
            check(!task.take(1000,"A",id));
            check(!new Delay(op,"A",id,1,0).take(1000,"B",id));
        }
        check(!new Delay(Wire.SOLVE,"A",id,1,0).take(1000,"A",UUID.randomUUID()));
        check(Delay.clock(3599000).equals("59:59"));
        check(Delay.clock(59999).equals("01:00"));
        for (int seconds : new int[]{0,-1,3600}) {
            try { new Delay(Wire.CAPTURE,"A",null,seconds,0); throw new AssertionError(); }
            catch (IllegalArgumentException expected) { checks++; }
        }
        try { new Delay(Wire.SOLVE,"A",null,5,0); throw new AssertionError(); }
        catch (IllegalArgumentException expected) { checks++; }
    }
    public static void main(String[] args) throws Exception {
        wire(); ui(); routes(); slowNetwork(); timers(); System.out.println("Passed " + checks + " checks");
    }
}
