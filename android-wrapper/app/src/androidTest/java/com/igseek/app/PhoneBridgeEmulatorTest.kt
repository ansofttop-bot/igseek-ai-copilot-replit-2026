package com.igseek.app

import android.app.UiAutomation
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Disposable AOSP emulator only. No internet, vendor chat accounts, or outgoing messages.
 * Exercise the actual origin-scoped bridge + session + accessibility service in the background.
 * The test document can only wait, inspect metadata and stop. It never clicks in an external app.
 */
@RunWith(AndroidJUnit4::class)
class PhoneBridgeEmulatorTest {
    private fun webView(node: View): WebView? {
        if (node is WebView) return node
        if (node is ViewGroup) for (index in 0 until node.childCount)
            webView(node.getChildAt(index))?.let { return it }
        return null
    }

    private fun until(name: String, assertReady: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 15_000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (assertReady()) return
            Thread.sleep(150)
        }
        fail("Timed out waiting for $name")
    }

    // A fresh launch in the test APK exercises the real background WebView
    // message port, visual consent, Android re-observation, gesture and answer.
    @Test fun visualSessionInAnotherApp() {
        assumeTrue(Build.VERSION.SDK_INT>=34)
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
        fun shell(cmd:String)=ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(cmd))
            .bufferedReader().use { it.readText().trim() }
        assumeTrue(shell("getprop ro.kernel.qemu")=="1")
        val old=shell("settings get secure enabled_accessibility_services")
        assumeTrue(old.isEmpty() || old=="null")
        val enabled=shell("settings get secure accessibility_enabled")
        val ctx=inst.targetContext
        val service=ComponentName(ctx,PhoneAppService::class.java).flattenToString()
        val info=ui.serviceInfo
        val originalFlags=info.flags
        var host:MainActivity?=null
        try {
            info.flags=originalFlags or android.accessibilityservice.AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
            ui.serviceInfo=info
            shell("settings put secure enabled_accessibility_services $service")
            shell("settings put secure accessibility_enabled 1")
            until("service") { PhoneAppService.connected!=null }
            val activity=inst.startActivitySync(Intent(ctx,MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
            host=activity
            lateinit var view:WebView
            inst.runOnMainSync {
                view=requireNotNull(webView(activity.window.decorView))
                view.stopLoading()
                view.webViewClient=object: WebViewClient() {
                    override fun shouldInterceptRequest(v: WebView, r: android.webkit.WebResourceRequest) =
                        android.webkit.WebResourceResponse("text/html","utf-8","<title>Local</title>".byteInputStream())
                }
                view.loadDataWithBaseURL("https://igseekai.vercel.app/","<script>window.prism=true</script>","text/html","utf-8",null)
            }
            fun js(script:String):String {
                val done=CountDownLatch(1)
                var result=""
                inst.runOnMainSync { view.evaluateJavascript(script) { result=it.orEmpty();done.countDown() } }
                assertTrue(done.await(8,TimeUnit.SECONDS))
                return result
            }
            until("test WebView") {
                var ready=false
                inst.runOnMainSync { ready=activity.canStartPhoneTask() }
                ready&&js("window.prism===true&&!!window.IGseekDevice")=="true"
            }
            val start=SystemClock.elapsedRealtime()
            js("""
              (()=>{
                const session="visual-probe-session-001";
                const send=data=>IGseekDevice.postMessage(JSON.stringify({...data,session}));
                window.framesSeen=0;window.outcome="running";
                IGseekDevice.addEventListener("message",e=>{
                  const r=JSON.parse(e.data);
                  if(r.id!=="start")return;
                  if(r.status!=="partial"){window.outcome=r.status;return;}
                  const f=JSON.parse(r.text);
                  ++window.framesSeen;
                  if(!f.visual||f.app!=="PrismFixture"||framesSeen>2){window.outcome="bad frame";return;}
                  let proposal;
                  if(!f.steps){
                    const row=f.rows.find(r=>r.role==="VisualShape"&&r.label.startsWith("blue "));
                    if(!row){window.outcome="missing target";return;}
                    const [l,t,r,b]=row.box,x=(l+r)>>1,y=(t+b)>>1;
                    proposal={op:"gesture",id:row.id,ms:95,paths:[[x,y,x,y]]};
                  }else if(f.steps===1&&f.rows.some(r=>r.role==="VisualText"&&r.label==="VICTORY")&&
                    f.progress.trail[0].op==="gesture"&&f.progress.trail[0].outcome==="accepted"){
                    proposal={op:"answer",text:"VICTORY"};
                  }else{window.outcome="unverified";return;}
                  send({id:"step"+framesSeen,action:"phoneStep",frame:f.frame,proposal});
                });
                send({id:"start",action:"phoneStart",protocol:2,visual:1,
                  goal:"IGseek Action: Open PrismFixture in visual mode and tap the blue rectangle."});
              })()
            """.trimIndent())
            fun approve(label:String){
                until("local consent button") {
                    val state=js("window.outcome")
                    assertEquals("Stopped before consent","\"running\"",state)
                    if(ui.rootInActiveWindow?.packageName?.toString()!=inst.context.packageName)return@until false
                    val button=ui.windows.filter { it.type==android.view.accessibility.AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY }
                        .flatMap { it.root?.findAccessibilityNodeInfosByText(label).orEmpty() }
                        .singleOrNull { it.packageName?.toString()==ctx.packageName && it.text?.toString()==label && it.isClickable }
                    button?.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK)==true
                }
            }
            approve("Разрешить на сеанс")
            approve("Выполнить один раз")
            until("verified outcome") { js("window.outcome")!="\"running\"" }
            val result=js("window.outcome")
            val count=js("window.framesSeen")
            android.util.Log.i("IGseekVisionTest","bridge=$result frames=$count elapsedMs="+(SystemClock.elapsedRealtime()-start))
            assertEquals("\"answer\"",result)
            assertEquals("2",count)
        } finally {
            inst.runOnMainSync { host?.finish() }
            info.flags=originalFlags
            ui.serviceInfo=info
            shell("settings delete secure enabled_accessibility_services")
            if(enabled=="1"||enabled=="0")shell("settings put secure accessibility_enabled $enabled")
            else shell("settings delete secure accessibility_enabled")
            inst.uiAutomation
        }
    }

    @Test fun twoInstalledAppsThroughBackgroundWebViewAndStop() {
        assumeTrue(Build.VERSION.SDK_INT >= 30 && (Build.FINGERPRINT.contains("generic") ||
            Build.MODEL.contains("sdk") || Build.HARDWARE in setOf("ranchu", "goldfish")))
        val inst = InstrumentationRegistry.getInstrumentation()
        val automation = inst.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
        fun shell(command: String): String = ParcelFileDescriptor.AutoCloseInputStream(
            automation.executeShellCommand(command)).bufferedReader().use { it.readText().trim() }
        assumeTrue(shell("getprop ro.kernel.qemu") == "1")
        val context = inst.targetContext
        val pm = context.packageManager
        val stock = listOf("com.android.deskclock", "com.android.calculator2", "com.android.documentsui",
            "com.android.webview.shell", "com.android.quicksearchbox", "com.android.gallery3d",
            "com.android.music", "com.android.calendar", "com.android.contacts",
            "com.android.email", "com.android.dialer", "com.android.messaging")
        val candidates = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .filter { it.activityInfo.exported && it.activityInfo.packageName in stock }
            .distinctBy { it.activityInfo.packageName }
            .sortedBy { stock.indexOf(it.activityInfo.packageName) }
        assertTrue("Need two stock AOSP apps. Found " + candidates.map { it.activityInfo.packageName }, candidates.size >= 2)
        val old = shell("settings get secure enabled_accessibility_services")
        assumeTrue(old.isEmpty() || old == "null")
        val oldEnabled = shell("settings get secure accessibility_enabled")
        val service = ComponentName(context, PhoneAppService::class.java).flattenToString()
        try {
            shell("settings put secure enabled_accessibility_services $service")
            shell("settings put secure accessibility_enabled 1")
            until("accessibility connection") {
                var connected = false
                inst.runOnMainSync { connected = PhoneAppService.connected != null }
                connected
            }
            val verified = mutableListOf<String>()
            val observed = mutableListOf<String>()
            for (candidate in candidates) {
                if (verified.size == 2) break
                val label = candidate.loadLabel(pm).toString()
                // Re-entry through am start delivers a new intent. ActivityScenario
                // cannot track this task during the transient STARTED state on API 34.
                val host = inst.startActivitySync(Intent(context, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
                try {
                    lateinit var view: WebView
                    inst.runOnMainSync {
                        view = requireNotNull(webView(host.window.decorView))
                        view.stopLoading()
                        view.webViewClient = object : WebViewClient() {
                            override fun shouldInterceptRequest(v: WebView, r: android.webkit.WebResourceRequest) =
                                android.webkit.WebResourceResponse("text/html", "utf-8", "<title>Action test</title>".byteInputStream())
                        }
                        // Do not use /app here. A service worker installed by a previous
                        // frontend test can serve the production shell at that URL.
                        view.loadDataWithBaseURL("https://igseekai.vercel.app/",
                            "<!doctype html><html><head><script>window.actionDocument=true</script></head><body>Local test</body></html>",
                            "text/html", "utf-8", null)
                    }
                    fun evaluate(js: String): String {
                        val done = CountDownLatch(1)
                        var result = ""
                        inst.runOnMainSync { view.evaluateJavascript(js) { result = it.orEmpty(); done.countDown() } }
                        assertTrue("WebView stalled in background", done.await(8, TimeUnit.SECONDS))
                        return result
                    }
                    fun ready(): Boolean {
                        var allowed = false
                        inst.runOnMainSync { allowed = host.canStartPhoneTask() }
                        return allowed
                    }
                    // Android requires window focus. An embedded document need not
                    // hold input focus (notably while the splash view is present).
                    until("isolated document") { evaluate("window.actionDocument===true") == "true" }
                    until("origin-bound bridge") { evaluate("!!window.IGseekDevice") == "true" }
                    until("unlocked IGseek window") { ready() }
                    val goal = JSONObject.quote("IGseek Action: Open $label and inspect the current screen")
                    val sessionId = JSONObject.quote(java.util.UUID.randomUUID().toString())
                    evaluate("""
                        (() => {
                          const session = $sessionId, frames = new Set();
                          window.outcome = "starting";
                          const send = data => IGseekDevice.postMessage(JSON.stringify({...data,session}));
                          IGseekDevice.addEventListener("message", e => {
                            const r=JSON.parse(e.data);
                            if (r.id!=="start") return;
                            if (r.status!=="partial") { window.outcome=r.status; return; }
                            const f=JSON.parse(r.text);
                            if (f.app!==${JSONObject.quote(label)} || !f.rows.length || f.progress.v!==1 ||
                                frames.has(f.frame)) { window.outcome="bad frame"; return; }
                            frames.add(f.frame);
                            window.count=frames.size;
                            if(frames.size===1) send({id:"wait",action:"phoneStep",frame:f.frame,proposal:{op:"wait"}});
                            else send({id:"stop",action:"phoneStop"});
                          });
                          send({id:"start",action:"phoneStart",goal:$goal,protocol:2});
                        })()
                    """.trimIndent())
                    until("two frames in $label") { evaluate("window.outcome!=='starting'") == "true" }
                    val result = evaluate("window.outcome")
                    val frames = evaluate("window.count || 0")
                    val pkg = candidate.activityInfo.packageName
                    val active = automation.rootInActiveWindow?.packageName
                    observed.add("$pkg $result $frames active=$active")
                    android.util.Log.i("IGseekTestApps", observed.last())
                    if (result == "\"protected\"") {
                        // First-run permission gates are common on clean AOSP images.
                        // Do not grant permissions or count this app among the successes.
                        assertEquals("No frames from protected app: $observed", "0", frames)
                    } else {
                        assertEquals(observed.toString(), "\"cancelled\"", result)
                        assertEquals(observed.toString(), "2", frames)
                        assertEquals(observed.toString(), pkg, active?.toString())
                        verified.add(pkg)
                    }
                    shell("am start -W -f 0x10020000 -n " + ComponentName(context,MainActivity::class.java).flattenToString())
                    until("return to Assistant") { ready() }
                } finally {
                    inst.runOnMainSync { host.finish() }
                    until("activity cleanup") {
                        var destroyed = false
                        inst.runOnMainSync { destroyed = host.isDestroyed }
                        destroyed
                    }
                }
            }
            assertEquals("Need two verified stock apps: $observed", 2, verified.distinct().size)
        } finally {
            shell("settings delete secure enabled_accessibility_services")
            if (oldEnabled == "1" || oldEnabled == "0") shell("settings put secure accessibility_enabled $oldEnabled")
            else shell("settings delete secure accessibility_enabled")
            inst.uiAutomation
        }
    }
}
