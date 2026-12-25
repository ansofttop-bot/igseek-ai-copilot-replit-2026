package io.igseek.remote;

import android.app.*;
import android.content.*;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Installed only on the CI emulator. Does not launch or sign in to DeepSeek. */
public final class Smoke extends Instrumentation {
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Bundle report = new Bundle();
        ExecutorService disk = Executors.newSingleThreadExecutor();
        try {
            Receiver activity = (Receiver) startActivitySync(new Intent(getTargetContext(),Receiver.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            waitForIdleSync();
            if (activity.isFinishing()) throw new AssertionError("Receiver did not launch");
            checkReset(activity);
            report.putString("reset", "CAPTURE_CANCELLED_AND_HOME_VISIBLE");
            CompletableFuture<Uri> result = new CompletableFuture<>();
            runOnMainSync(() -> {
                TextureView texture = new TextureView(activity);
                activity.setContentView(texture);
                new RearCamera(activity,texture,disk).start((uri,thumb) -> result.complete(uri));
            });
            Uri uri = result.get(22,TimeUnit.SECONDS);
            if (uri == null) throw new AssertionError("No JPEG saved");
            ContentResolver resolver = activity.getContentResolver();
            BitmapFactory.Options size = new BitmapFactory.Options();
            size.inJustDecodeBounds = true;
            try (java.io.InputStream input = resolver.openInputStream(uri)) {
                BitmapFactory.decodeStream(input,null,size);
            }
            if (size.outHeight < 1 || size.outWidth < 1 || !"image/jpeg".equals(size.outMimeType))
                throw new AssertionError("Invalid image");
            report.putString("photo", size.outWidth + "x" + size.outHeight);
            Intent share = activity.share(uri);
            if (!Intent.ACTION_SEND.equals(share.getAction()) || !"com.deepseek.chat".equals(share.getPackage())
                    || !ChatFlow.PROMPT.equals(share.getStringExtra(Intent.EXTRA_TEXT))
                    || !uri.equals(share.getParcelableExtra(Intent.EXTRA_STREAM))
                    || !uri.equals(share.getClipData().getItemAt(0).getUri())
                    || (share.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0)
                throw new AssertionError("Invalid share intent");
            ShotProvider.offer(activity,displayName(resolver,uri),uri);
            try { checkPicker(activity, uri); } finally { ShotProvider.clear(activity); }
            report.putString("picker", "EXACT_JPEG_OK");
            resolver.delete(uri,null,null);
            checkControls(activity);
            checkScroll(activity);
            report.putString("scroll","READ_BUTTON_FOUND_AFTER_SCROLL");
            report.putString("result","REMOTE_SMOKE_OK");
            finish(Activity.RESULT_OK, report);
        } catch (Throwable problem) {
            report.putString("error", android.util.Log.getStackTraceString(problem));
            finish(Activity.RESULT_CANCELED, report);
        } finally { disk.shutdownNow(); }
    }

    // Exercise the same cleanup used by the Bluetooth reset before committing a JPEG.
    private void checkReset(Receiver activity) throws Exception {
        CompletableFuture<Integer> pending = new CompletableFuture<>();
        runOnMainSync(() -> {
            activity.capture(new Wire(Wire.CAPTURE, java.util.UUID.randomUUID()),pending);
            activity.restartCycle();
        });
        if (pending.get(3,TimeUnit.SECONDS) != Wire.NOT_READY)
            throw new AssertionError("Reset did not cancel pending capture");
        UiAutomation automation = getUiAutomation();
        runOnMainSync(() -> activity.startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS)));
        waitForWindow(automation, false);
        runOnMainSync(() -> activity.startActivity(ResetChannel.home(activity)));
        waitForWindow(automation, true);
        waitForIdleSync();
        if (activity.isDestroyed() || !activity.visible || activity.isFinishing())
            throw new AssertionError("Receiver did not resume");
    }
    private void waitForWindow(UiAutomation automation,boolean home) throws Exception {
        for (int i=0;i<40;i++) {
            SystemClock.sleep(200);
            android.view.accessibility.AccessibilityNodeInfo root = automation.getRootInActiveWindow();
            if (root == null) continue;
            String name = String.valueOf(root.getPackageName());
            if (!home && name.equals("com.android.settings")) return;
            if (home && name.equals("io.igseek.receiver")
                    && !root.findAccessibilityNodeInfosByText("Снимок появится здесь").isEmpty()) return;
        }
        throw new AssertionError("Expected window not visible, home=" + home);
    }

    public static final class PickResult extends Fragment {
        final CompletableFuture<Uri> result = new CompletableFuture<>();
        @Override public void onActivityResult(int requestCode, int code, Intent data) {
            result.complete(code == Activity.RESULT_OK && data != null ? data.getData() : null);
        }
    }

    private static String displayName(ContentResolver resolver, Uri uri) {
        try (android.database.Cursor cursor = resolver.query(uri,
                new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) throw new AssertionError("Missing JPEG");
            return cursor.getString(0);
        }
    }
    private void checkPicker(Activity activity, Uri uri) throws Exception {
        String name = displayName(activity.getContentResolver(), uri);
        if (!ChatMap.validName(name)) throw new AssertionError("Unexpected filename");
        UiAutomation automation = getUiAutomation();
        PickResult request = new PickResult();
        runOnMainSync(() -> {
            activity.getFragmentManager().beginTransaction().add(request,"result").commitNow();
            LinearLayout menu = new LinearLayout(activity);
            menu.setOrientation(LinearLayout.VERTICAL);
            menu.setPadding(20,120,20,20);
            menu.addView(new EditText(activity));
            Button plus = new Button(activity);
            plus.setContentDescription("Вложения");
            plus.setOnClickListener(v -> {
                menu.removeAllViews();
                Button files = new Button(activity);
                files.setText("Документ");
                files.setAllCaps(false);
                files.setOnClickListener(b -> request.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), 42));
                menu.addView(files);
            });
            menu.addView(plus);
            activity.setContentView(menu);
        });
        ChatFlow flow = new ChatFlow(0,false,name);
        ChatWindow composer = sample(automation);
        if (flow.step(composer.screen,1800) != ChatFlow.Action.OPEN_ADD || !composer.click(Labels.Kind.ADD))
            throw new AssertionError("Attachment menu missing");
        ChatWindow menu = sample(automation);
        if (flow.step(menu.screen,2500) != ChatFlow.Action.OPEN_FILES || !menu.click(Labels.Kind.FILES))
            throw new AssertionError("Files action missing");
        PhotoPicker.Layout layout = new PhotoPicker.Layout();
        String lastPackage = "none";
        long start = SystemClock.elapsedRealtime();
        while (SystemClock.elapsedRealtime() - start < 15000) {
            SystemClock.sleep(450);
            android.view.accessibility.AccessibilityNodeInfo root = automation.getRootInActiveWindow();
            if (root == null) continue;
            lastPackage = String.valueOf(root.getPackageName());
            if (!ChatMap.documents(lastPackage)) continue;
            PhotoPicker picker = new PhotoPicker(root, name);
            ChatFlow.Action action = flow.step(picker.screen,3000 + SystemClock.elapsedRealtime() - start);
            if (action == ChatFlow.Action.WAIT) {
                layout.switchIfNeeded(picker,SystemClock.elapsedRealtime());
                continue;
            }
            if (action != ChatFlow.Action.PICK_FILE || !picker.select()) {
                StringBuilder info = new StringBuilder("File choice failed: " + action + " matches=" + picker.screen.matches);
                describe(root,info,0);
                throw new AssertionError(info.toString());
            }
            Uri actual = request.result.get(8,TimeUnit.SECONDS);
            if (actual == null || !name.equals(displayName(activity.getContentResolver(), actual)))
                throw new AssertionError("Wrong result from DocumentsUI");
            try (java.io.InputStream data = activity.getContentResolver().openInputStream(actual)) {
                if (data == null || data.read()!=255 || data.read()!=216) throw new AssertionError("JPEG not readable");
            }
            return;
        }
        StringBuilder debug = new StringBuilder("Picker package=" + lastPackage);
        if (ChatMap.documents(lastPackage)) describe(automation.getRootInActiveWindow(),debug,0);
        throw new AssertionError(debug.toString());
    }
    // Only on the disposable emulator. No UI diagnostics are part of either app.
    private void describe(android.view.accessibility.AccessibilityNodeInfo n,StringBuilder out,int level) {
        if (n == null || level>25 || out.length()>3000) return;
        if (n.getText()!=null || n.getContentDescription()!=null || n.isClickable())
            out.append("\n").append(n.getViewIdResourceName()).append(" ")
                .append(n.getText()).append(" / ").append(n.getContentDescription()).append(" click=").append(n.isClickable()).append(" action=").append(ChatWindow.canClick(n));
        for (int i=0;i<n.getChildCount();i++) describe(n.getChild(i),out,level+1);
    }

    // Test the production accessibility parser on our own mock controls, never on a user's chat.
    private void checkControls(Activity activity) throws Exception {
        UiAutomation automation = getUiAutomation();
        AtomicInteger clicks = new AtomicInteger();
        runOnMainSync(() -> {
            LinearLayout column = new LinearLayout(activity);
            column.setOrientation(LinearLayout.VERTICAL);
            column.setPadding(20,120,20,20);
            EditText input = new EditText(activity);
            column.addView(input);
            Button remove = new Button(activity);
            remove.setContentDescription("Прикрепленное фото");
            column.addView(remove);
            Button send = new Button(activity);
            send.setAccessibilityDelegate(new android.view.View.AccessibilityDelegate() {
                @Override public void onInitializeAccessibilityNodeInfo(android.view.View v,
                        android.view.accessibility.AccessibilityNodeInfo info) {
                    super.onInitializeAccessibilityNodeInfo(v,info);
                    info.addAction(new android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction(
                        android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK,"Отправить в DeepSeek"));
                }
            });
            send.setOnClickListener(v -> {
                if (ChatFlow.PROMPT.contentEquals(input.getText())) clicks.incrementAndGet();
                column.removeAllViews();
                for (String line : new String[]{"Вы: " + ChatFlow.PROMPT, "DeepSeek:", "Thought for 2 seconds", "42"}) {
                    TextView text = new TextView(activity);
                    text.setText(line); column.addView(text);
                }
                Button read = new Button(activity); read.setContentDescription("Прочитать ответ вслух");
                read.setOnClickListener(b -> { clicks.incrementAndGet(); column.removeAllViews(); column.addView(new EditText(activity)); }); column.addView(read);
            });
            column.addView(send,140,130);
            activity.setContentView(column);
        });
        ChatFlow flow = new ChatFlow(0,true,"Remote_0123456789abcdef.jpg");
        ChatWindow draft = sample(automation);
        if (flow.step(draft.screen,1500)!=ChatFlow.Action.FILL) throw new AssertionError("Missing thumbnail");
        if (!draft.screen.editor || draft.screen.attachments != 1 || !draft.fill())
            throw new AssertionError("Cannot detect empty field or attachment");
        ChatWindow ready = sample(automation);
        if (flow.step(ready.screen,2400)!=ChatFlow.Action.SEND ||
                flow.step(ready.screen,2500)!=ChatFlow.Action.WAIT) throw new AssertionError("Send once");
        android.graphics.Rect target = ready.sendTarget();
        if (!ChatFlow.PROMPT.equals(ready.screen.draft) || target == null)
            throw new AssertionError("Cannot locate send target");
        long start = SystemClock.uptimeMillis();
        for (int action : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(start,SystemClock.uptimeMillis(),action,
                target.exactCenterX(),target.exactCenterY(),0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            if (!automation.injectInputEvent(event,true)) throw new AssertionError("Touch failed");
            event.recycle();
            SystemClock.sleep(70);
        }
        ChatWindow answer = sample(automation);
        if (flow.step(answer.screen,3000)!=ChatFlow.Action.WAIT ||
                flow.step(answer.screen,5100)!=ChatFlow.Action.NATIVE) throw new AssertionError("Auto read");
        ChatFlow.Repeat repeat = new ChatFlow.Repeat();
        repeat.remember(answer.screen);
        repeat.started(5100);
        if (!"42".equals(answer.screen.answer) || !answer.screen.read || !answer.click(Labels.Kind.READ))
            throw new AssertionError("Cannot locate test answer");
        waitForIdleSync();
        ChatWindow hidden = sample(automation);
        if (hidden.screen.read || !hidden.screen.answer.isEmpty() ||
                repeat.replay(hidden.screen,true,140100)!=ChatFlow.Action.LOCAL ||
                !"42".equals(repeat.text())) throw new AssertionError("Lost cached reply after redraw");
        repeat.started(140100);
        if (!repeat.due(275100) || !"42".equals(repeat.text())) throw new AssertionError("Second replay");
        repeat.clear();
        if (clicks.get() != 2) throw new AssertionError("Unexpected action count " + clicks);
    }
    private void checkScroll(Activity activity) throws Exception {
        UiAutomation automation = getUiAutomation();
        AtomicInteger clicks = new AtomicInteger();
        runOnMainSync(() -> {
            ScrollView list = new ScrollView(activity);
            LinearLayout content = new LinearLayout(activity);
            content.setOrientation(LinearLayout.VERTICAL);
            list.addView(content);
            int height = activity.getResources().getDisplayMetrics().heightPixels;
            TextView prompt = new TextView(activity);
            prompt.setText("Вы: " + ChatFlow.PROMPT);
            content.addView(prompt);
            for (int i=0;i<8;i++) {
                TextView part = new TextView(activity);
                part.setText("Ответ "+i);
                content.addView(part,-1,height/4);
            }
            Button read = new Button(activity);
            read.setContentDescription("Прочитать вслух");
            read.setOnClickListener(v -> clicks.incrementAndGet());
            content.addView(read);
            activity.setContentView(list);
        });
        ChatFlow flow = new ChatFlow(0);
        ChatFlow.Screen ready = new ChatFlow.Screen();
        ready.editor=ready.send=true; ready.attachments=1; ready.draft=ChatFlow.PROMPT;
        if (flow.step(ready,1000)!=ChatFlow.Action.SEND) throw new AssertionError("Setup");
        ChatWindow current = sample(automation);
        if (current.screen.read) throw new AssertionError("Button must start offscreen");
        long now = 2000;
        for(int i=0;i<8 && !current.screen.read;i++) {
            if(flow.step(current.screen,now)!=ChatFlow.Action.SCROLL || !current.scrollDown())
                throw new AssertionError("Scroll failed on page "+i+" prompt="+current.screen.prompt+
                    " scrollable="+current.screen.scrollable);
            SystemClock.sleep(650);
            current=sample(automation);
            now+=1200;
        }
        if(!current.screen.read || flow.step(current.screen,now)!=ChatFlow.Action.WAIT ||
                flow.step(current.screen,now+2100)!=ChatFlow.Action.NATIVE ||
                current.scrollDown() || !current.click(Labels.Kind.READ))
            throw new AssertionError("Read button missing after scroll");
        waitForIdleSync();
        if(clicks.get()!=1) throw new AssertionError("Read click count");
    }
    private ChatWindow sample(UiAutomation automation) throws Exception {
        waitForIdleSync();
        automation.waitForIdle(400,5000);
        android.view.accessibility.AccessibilityNodeInfo root = automation.getRootInActiveWindow();
        if (root == null || !"io.igseek.receiver".contentEquals(root.getPackageName()))
            throw new AssertionError("Test window missing");
        return new ChatWindow(root,"Remote_0123456789abcdef.jpg");
    }
}
