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

/** Installed only on the CI emulator. Does not launch or sign in to ChatGPT. */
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
            if (!Intent.ACTION_SEND.equals(share.getAction()) || !ChatAssistant.APP.equals(share.getPackage())
                    || !ChatFlow.PROMPT.equals(share.getStringExtra(Intent.EXTRA_TEXT))
                    || !uri.equals(share.getParcelableExtra(Intent.EXTRA_STREAM))
                    || !uri.equals(share.getClipData().getItemAt(0).getUri())
                    || (share.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0)
                throw new AssertionError("Invalid share intent");
            resolver.delete(uri,null,null);
            checkControls(activity);
            report.putString("result","REMOTE_SMOKE_OK");
            finish(Activity.RESULT_OK, report);
        } catch (Throwable problem) {
            report.putString("error", android.util.Log.getStackTraceString(problem));
            finish(Activity.RESULT_CANCELED, report);
        } finally { disk.shutdownNow(); }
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
            remove.setContentDescription("Remove attachment");
            column.addView(remove);
            Button send = new Button(activity);
            send.setContentDescription("Отправить сообщение");
            send.setOnClickListener(v -> {
                if (ChatFlow.PROMPT.contentEquals(input.getText())) clicks.incrementAndGet();
                column.removeAllViews();
                for (String line : new String[]{ChatFlow.PROMPT, "42"}) {
                    TextView text = new TextView(activity);
                    text.setText(line); column.addView(text);
                }
                Button read = new Button(activity); read.setContentDescription("Read aloud");
                read.setOnClickListener(b -> clicks.incrementAndGet()); column.addView(read);
            });
            column.addView(send);
            activity.setContentView(column);
        });
        ChatWindow draft = sample(automation);
        if (!draft.screen.editor || draft.screen.attachments != 1 || !draft.fill())
            throw new AssertionError("Cannot detect empty field or attachment");
        ChatWindow ready = sample(automation);
        if (!ChatFlow.PROMPT.equals(ready.screen.draft) || !ready.click(Labels.Kind.SEND))
            throw new AssertionError("Cannot send prompt");
        ChatWindow answer = sample(automation);
        if (!"42".equals(answer.screen.answer) || !answer.screen.read || !answer.click(Labels.Kind.READ))
            throw new AssertionError("Cannot locate test answer");
        waitForIdleSync();
        if (clicks.get() != 2) throw new AssertionError("Unexpected action count " + clicks);
    }
    private ChatWindow sample(UiAutomation automation) throws Exception {
        waitForIdleSync();
        automation.waitForIdle(400,5000);
        android.view.accessibility.AccessibilityNodeInfo root = automation.getRootInActiveWindow();
        if (root == null || !"io.igseek.receiver".contentEquals(root.getPackageName()))
            throw new AssertionError("Test window missing");
        return new ChatWindow(root);
    }
}
