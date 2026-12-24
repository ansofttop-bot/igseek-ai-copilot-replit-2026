package io.igseek.remote;

import android.content.Context;
import android.media.*;
import android.os.Build;
import java.util.List;

final class AudioGuard {
    static final AudioAttributes MEDIA = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private static boolean personal(AudioDeviceInfo d) {
        switch (d.getType()) {
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_HEARING_AID: return true;
            default: return false;
        }
    }
    static boolean headphones(Context context) {
        AudioManager audio = context.getSystemService(AudioManager.class);
        if (audio == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= 33) {
                List<AudioDeviceInfo> route = audio.getAudioDevicesForAttributes(MEDIA);
                if (route.isEmpty()) return false;
                for (AudioDeviceInfo d : route) if (!personal(d)) return false;
                return true;
            }
            for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS))
                if (personal(d)) return true;
        } catch (RuntimeException unavailable) { return false; }
        return false;
    }
}
