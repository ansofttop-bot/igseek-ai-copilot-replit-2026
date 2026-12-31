package com.igseek.app;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;

// Separate application in the instrumentation APK only. No production UI,
// test hooks in the agent, internet, accounts or model calls.
public final class PrismFixture extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(new View(this) {
            private final Paint brush = new Paint(Paint.ANTI_ALIAS_FLAG);
            private boolean finished;
            { setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS); }

            @Override protected void onDraw(Canvas canvas) {
                canvas.drawColor(Color.BLACK);
                brush.setTextSize(getWidth() * .095f);
                brush.setTextAlign(Paint.Align.CENTER);
                brush.setColor(Color.WHITE);
                canvas.drawText(finished ? "VICTORY" : "READY", getWidth()*.5f, getHeight()*.32f, brush);
                brush.setColor(finished ? Color.GREEN : Color.BLUE);
                canvas.drawRect(getWidth()*.4f, getHeight()*.52f, getWidth()*.6f, getHeight()*.65f, brush);
            }

            @Override public boolean onTouchEvent(MotionEvent e) {
                if (e.getActionMasked()==MotionEvent.ACTION_UP &&
                    e.getX()>=getWidth()*.4f && e.getX()<=getWidth()*.6f &&
                    e.getY()>=getHeight()*.52f && e.getY()<=getHeight()*.65f) {
                    finished=true;
                    invalidate();
                }
                return true;
            }
        });
    }
}
