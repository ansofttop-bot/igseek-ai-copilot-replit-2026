package com.igseek.app

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Rect
import android.text.InputType
import android.view.accessibility.AccessibilityNodeInfo as Node
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PhoneAppTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun serviceIsProtectedAndDormant() {
        val pm = context.packageManager
        val match = pm.queryIntentServices(Intent(AccessibilityService.SERVICE_INTERFACE)
            .setPackage(context.packageName), PackageManager.GET_META_DATA).single()
        assertEquals(Manifest.permission.BIND_ACCESSIBILITY_SERVICE, match.serviceInfo.permission)
        assertEquals(PhoneAppService::class.java.name, match.serviceInfo.name)
        assertNotNull(match.serviceInfo.loadXmlMetaData(pm, AccessibilityService.SERVICE_META_DATA))
        assertNull(PhoneAppService.connected)
    }

    @Suppress("DEPRECATION")
    @Test fun screenIsPackageBoundAndWithholdsProtectedData() {
        val node = Node.obtain().apply {
            packageName = "example.notes"
            className = "android.widget.Button"
            text = "Search"
            isVisibleToUser = true
            isEnabled = true
            isClickable = true
            addAction(Node.ACTION_CLICK)
        }
        assertNull(PhoneScreen.read(node, "example.other"))
        val screen = PhoneScreen.read(node, "example.notes")!!.first
        assertEquals("Search", screen.rows.single().label)
        assertEquals(listOf("tap"), screen.rows.single().actions)
        node.text = "Delete"
        assertTrue(PhoneScreen.read(node, "example.notes")!!.first.rows.single().actions.isEmpty())
        node.isPassword = true
        assertNull(PhoneScreen.read(node, "example.notes"))
        assertTrue(PhoneScreen.sensitive(InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD, ""))
        assertTrue(PhoneScreen.sensitive(0, "Код подтверждения"))
        assertFalse(PhoneAppSession.canInspect("com.android.settings"))
        assertFalse(PhoneAppSession.canInspect("com.example.bank"))
        assertTrue(PhoneAppSession.canInspect("org.telegram.messenger"))
    }

    @Test fun noArbitraryTextOrUnreviewedCommands() {
        val screen = PhoneScreen(10, listOf(PhoneRow("Search", "EditText", listOf("type"),
            Rect(0, 0, 120, 55), "search", "0", null)))
        fun read(raw: String) = PhoneAction.parse(JSONObject(raw), screen, "Find oranges")
        assertNotNull(read("""{"op":"type","id":0,"text":"oranges"}"""))
        assertNull(read("""{"op":"type","id":0,"text":"secret"}"""))
        assertNull(read("""{"op":"type","id":0,"text":"oranges","extra":true}"""))
        assertNull(read("""{"op":"tap","id":0}"""))
        assertNull(read("""{"op":"type","id":1,"text":"oranges"}"""))
        assertNull(read("""{"op":"intent","id":0}"""))
        assertNotEquals(screen, screen.copy(window = 11))
    }
}
