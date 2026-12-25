package io.igseek.remote;

import android.app.*;
import android.content.Intent;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.util.concurrent.atomic.*;

public final class TimerSmoke extends Instrumentation {
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Bundle report = new Bundle();
        try {
            Sender host = (Sender)startActivitySync(new Intent(getTargetContext(),Sender.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            waitForIdleSync();
            AtomicReference<Throwable> error = new AtomicReference<>();
            runOnMainSync(() -> {
                try {
                    if (!button(host.page,"Сделать фото").isLongClickable() ||
                        !button(host.page,"Открыть DeepSeek").isLongClickable())
                        throw new AssertionError("Long press missing");
                    for (int op : new int[]{Wire.CAPTURE, Wire.SOLVE}) {
                        AtomicInteger picked = new AtomicInteger();
                        AlertDialog dialog = TimerDialog.show(host, op, picked::set);
                        button(dialog.getWindow().getDecorView(),op==Wire.CAPTURE ? "10 с" : "1 мин").performClick();
                        dialog.getButton(AlertDialog.BUTTON_POSITIVE).performClick();
                        if (picked.get() != (op==Wire.CAPTURE ? 10 : 60)) throw new AssertionError("Preset");
                        picked.set(0);
                        TimerDialog.show(host, op, picked::set).getButton(AlertDialog.BUTTON_NEGATIVE).performClick();
                        if (picked.get()!=0) throw new AssertionError("Cancel");
                    }
                    if (host.prefs().getInt("delay_1",0)!=10 || host.prefs().getInt("delay_2",0)!=60)
                        throw new AssertionError("Independent settings");
                } catch (Throwable t) { error.set(t); }
            });
            if (error.get()!=null) throw new AssertionError(error.get());
            report.putString("result","TIMER_DIALOG_OK");
            finish(Activity.RESULT_OK,report);
        } catch (Throwable t) {
            report.putString("error",android.util.Log.getStackTraceString(t));
            finish(Activity.RESULT_CANCELED,report);
        }
    }
    private static Button button(View v,String label) {
        if (v instanceof Button && label.contentEquals(((Button)v).getText())) return (Button)v;
        if (v instanceof ViewGroup) {
            ViewGroup group=(ViewGroup)v;
            for (int i=0;i<group.getChildCount();i++) {
                Button match=button(group.getChildAt(i),label);
                if (match!=null) return match;
            }
        }
        return null;
    }
}
