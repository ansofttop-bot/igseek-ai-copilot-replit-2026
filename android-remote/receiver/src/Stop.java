package io.igseek.remote;

import android.content.*;

public final class Stop extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        ChatAssistant service = ChatAssistant.active;
        if (service != null) {
            service.resets.close();
            service.stop("Озвучка остановлена.");
        }
    }
}
