package com.igseek.app

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class NativeWebNavigationTest {
    @Test fun legitimateWebAuthAndHarmlessLinksStaySupported() {
        val google = "https://accounts.google.com/o/oauth2/v2/auth?state=local-test"
        val callback = "https://igseekai.vercel.app/api/assistant/oauth/callback?code=local-test"
        assertEquals(google, NativeWebNavigation.webUrl(google))
        assertEquals(callback, NativeWebNavigation.webUrl(callback))
        assertEquals(google, NativeWebNavigation.webFallback(
            "intent://accounts.google.com/o/oauth2/v2/auth?state=local-test#Intent;scheme=https;package=com.android.chrome;end"))
        for ((url, action) in listOf(google to Intent.ACTION_VIEW,
            "mailto:fixture@example.invalid?subject=Hello" to Intent.ACTION_SENDTO,
            "tel:+12345" to Intent.ACTION_DIAL)) {
            val result = requireNotNull(NativeWebNavigation.externalIntent(url))
            assertEquals(action, result.action)
            assertNull(result.component)
            assertNull(result.`package`)
            assertNull(result.selector)
            assertEquals(0, result.flags)
        }
    }

    @Test fun webContentCannotDispatchAndroidInstallerOrSourcePermissionIntents() {
        for (raw in listOf(
            "intent://settings#Intent;scheme=package;action=android.settings.MANAGE_UNKNOWN_APP_SOURCES;end",
            "intent://apk#Intent;scheme=content;action=android.intent.action.INSTALL_PACKAGE;end",
            "intent://accounts.google.com#Intent;scheme=https;action=android.intent.action.INSTALL_PACKAGE;end",
            "intent://accounts.google.com#Intent;scheme=https;action=android.settings.MANAGE_UNKNOWN_APP_SOURCES;end",
            "intent://accounts.google.com#Intent;scheme=https;component=com.android.packageinstaller/.PackageInstallerActivity;end",
            "intent://accounts.google.com#Intent;scheme=https;package=com.android.packageinstaller;end",
            "intent://accounts.google.com#Intent;scheme=https;SEL;action=android.intent.action.INSTALL_PACKAGE;end",
            "intent://accounts.google.com#Intent;scheme=https;launchFlags=0x10000000;end",
            "content://file.provider/apk",
            "file:///sdcard/Download/other.apk",
            "package:com.igseek.mobile",
            "market://details?id=other.app",
            "https://user@accounts.google.com/",
            "javascript:alert(1)"
        )) {
            assertNull(raw, NativeWebNavigation.externalIntent(raw))
            assertNull(raw, NativeWebNavigation.webFallback(raw))
        }
    }
}
