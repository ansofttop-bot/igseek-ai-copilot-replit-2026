package com.igseek.app

import android.app.UiAutomation
import android.content.ComponentName
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class PhoneVisionTest {
    @Test fun gestureBoundsAndWindowStaleness() {
        val scene=PhoneScreen(1,listOf(PhoneRow("PLAY","VisualText",listOf("gesture"),
            Rect(400,400,600,600),null,"visual",null)),Rect(0,0,1080,1920))
        fun step(paths:String,ms:Int=100)=PhoneGesture.parse(JSONObject(
            """{"op":"gesture","id":0,"ms":$ms,"paths":$paths}"""),scene)
        assertNull(step("[[499,500,1001,200]]"))
        assertNull(step("[[499,500,40,500]]",5000))
        assertNull(step("[[50,50,50,50]]"))
        assertNull(step("[[500,500,500,500],[500,500,500,500]]"))
        val g=requireNotNull(step("[[500,500,100,200],[720,400,850,400]]"))
        assertTrue(g.stable(scene,scene))
        assertFalse(g.stable(scene,scene.copy(window=2)))
        assertFalse(g.stable(scene,scene.copy(rows=listOf(scene.rows[0].copy(label="BUY")))))
        assertTrue(PhoneVision.restricted("Enter password"))
        assertTrue(PhoneVision.restricted("Verification code 998822"))
        if (Build.VERSION.SDK_INT>=34) {
            assertNull(g.build(scene.visual!!,listOf(Rect(100,100,650,1400))))
            assertEquals(2,g.build(scene.visual!!,emptyList())?.strokeCount)
        }
    }

    /** The foreground test app draws a canvas with no accessible labels.
     * Only the deltas from real MotionEvents change the level. */
    private class Board(activity:VisualProbeActivity):View(activity) {
        var position:Float?=null
        var level=0
        var swipes=0
        var fingers=0
        var down=0f
        private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
        init { importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
        override fun onDraw(canvas:Canvas) {
            canvas.drawColor(Color.BLACK)
            position?.let { x ->
                paint.color=Color.BLUE
                canvas.drawRect(width*x,height*.4f,width*(x+.17f),height*.55f,paint)
                return
            }
            paint.textSize=width*0.095f
            paint.textAlign=Paint.Align.CENTER
            paint.color=Color.WHITE
            canvas.drawText(listOf("START","BLOCK","RETRY","HOLD","DUAL","VICTORY")[level],
                width/2f,height*0.32f,paint)
            paint.color=listOf(Color.BLUE,Color.RED,Color.BLUE,Color.YELLOW,Color.CYAN,Color.GREEN)[level]
            val left=if(level==2) 0.25f else 0.45f
            canvas.drawRect(width*left,height*0.50f,width*(left+0.16f),height*0.64f,paint)
        }
        override fun onTouchEvent(e:MotionEvent):Boolean {
            if(e.actionMasked==MotionEvent.ACTION_DOWN) { fingers=1;down=e.x }
            fingers=maxOf(fingers,e.pointerCount)
            if(e.actionMasked==MotionEvent.ACTION_UP) {
                val expected=(if(level==2) 0.33 else 0.53)*width
                if(kotlin.math.abs(down-expected)>width*0.075 || e.y !in height*0.47f..height*0.68f) return true
                when(level) {
                    0,2 -> level++
                    1 -> if(e.x-down>width/5 && ++swipes==2) level++
                    3 -> if(e.eventTime-e.downTime>=450) level++
                    4 -> if(fingers==2) level++
                }
                invalidate()
            }
            return true
        }
    }

    @Test fun screenshotAndGesturesOnAnEmptyCanvas() {
        assumeTrue(Build.VERSION.SDK_INT>=34)
        val inst=InstrumentationRegistry.getInstrumentation()
        val ui=inst.getUiAutomation(UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES)
        fun shell(s:String)=ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(s))
            .bufferedReader().use { it.readText().trim() }
        assumeTrue(shell("getprop ro.kernel.qemu")=="1")
        val ctx=inst.targetContext
        val old=shell("settings get secure enabled_accessibility_services")
        assumeTrue(old.isEmpty() || old=="null")
        val enabled=shell("settings get secure accessibility_enabled")
        val service=ComponentName(ctx,PhoneAppService::class.java).flattenToString()
        try {
            shell("settings put secure enabled_accessibility_services $service")
            shell("settings put secure accessibility_enabled 1")
            ActivityScenario.launch(VisualProbeActivity::class.java).use { test ->
                lateinit var owner:PhoneAppSession
                lateinit var board:Board
                test.onActivity { a -> owner=PhoneAppSession(a);board=Board(a);a.setContentView(board) }
                var connected:PhoneAppService?=null
                val deadline=SystemClock.elapsedRealtime()+10000
                while(connected==null && SystemClock.elapsedRealtime()<deadline){
                    Thread.sleep(120)
                    inst.runOnMainSync { connected=PhoneAppService.connected }
                }
                val access=requireNotNull(connected)
                inst.runOnMainSync { access.begin(owner,ctx.packageName) }
                try {
                    Thread.sleep(600)
                    val times=mutableListOf<Long>()
                    fun scan():PhoneScreen? {
                        val start=SystemClock.elapsedRealtime()
                        val done=CountDownLatch(1)
                        var frame:PhoneScreen?=null
                        inst.runOnMainSync {
                            val window=access.rootInActiveWindow?.windowId ?: -1
                            val bounds=access.visualWindow(owner,window)
                            if(bounds==null) done.countDown()
                            else PhoneVision.capture(access,owner,window,bounds) { frame=it;done.countDown() }
                        }
                        assertTrue(done.await(11,TimeUnit.SECONDS))
                        times.add(SystemClock.elapsedRealtime()-start)
                        return frame
                    }
                    // Observe a moving opaque control with no text, then
                    // require normal OCR again when the heading appears.
                    val shapes=mutableListOf<Int>()
                    for(position in listOf(0.19f,0.46f,0.70f)){
                        test.onActivity { board.position=position; board.invalidate() }
                        Thread.sleep(150)
                        val moved=requireNotNull(scan())
                        assertFalse(moved.rows.any { it.role=="VisualText" })
                        shapes.add(moved.rows.first { it.role=="VisualShape" }.bounds.centerX())
                    }
                    assertTrue(shapes.zipWithNext().all { (left,right)->right-left>120 })
                    android.util.Log.i("IGseekVisionTest","movingControlMs=$times")
                    times.clear()
                    test.onActivity { board.position=null;board.invalidate() }
                    Thread.sleep(200)
                    val sequence=mutableListOf<String>()
                    val started=SystemClock.elapsedRealtime()
                    for(n in 0..6) {
                        val scene=requireNotNull(scan()) { "No window scene, step $n" }
                        val label=scene.rows.firstOrNull { it.role=="VisualText" }?.label?.uppercase()
                        val spot=scene.rows.indexOfFirst { it.role=="VisualShape" }
                        require(spot>=0) { "Missing region on step $n" }
                        val r=scene.rows[spot]
                        val color=r.label.substringBefore(" ")
                        sequence.add(color)
                        if(color=="green") { assertEquals("VICTORY",label);break }
                        val x=r.bounds.centerX()
                        val y=r.bounds.centerY()
                        val paths=when(color) {
                            "red" -> "[[$x,$y,830,$y]]"
                            "cyan" -> "[[$x,$y,$x,$y],[780,$y,780,$y]]"
                            else -> "[[$x,$y,$x,$y]]"
                        }
                        val ms=when(color) { "yellow"->600;"red"->215;else->90 }
                        val gesture=PhoneGesture.parse(JSONObject(
                            """{"op":"gesture","id":$spot,"ms":$ms,"paths":$paths}"""),scene)!!
                        val done=CountDownLatch(1)
                        var delivered=false
                        inst.runOnMainSync { access.dispatch(owner,scene,gesture){ delivered=it;done.countDown() } }
                        assertTrue("No callback",done.await(4,TimeUnit.SECONDS))
                        assertTrue("Cancelled at $n",delivered)
                        Thread.sleep(100)
                    }
                    assertEquals(listOf("blue","red","red","blue","yellow","cyan","green"),sequence)
                    test.onActivity { assertEquals(5,board.level);assertEquals(2,board.swipes) }
                    android.util.Log.i("IGseekVisionTest","frames=$sequence scanMs=$times totalMs="+
                        (SystemClock.elapsedRealtime()-started))
                    test.onActivity { it.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) }
                    Thread.sleep(500)
                    assertNull("Do not capture a secure window",scan())
                } finally { inst.runOnMainSync { access.end(owner) } }
            }
        } finally {
            shell("settings delete secure enabled_accessibility_services")
            if(enabled=="1" || enabled=="0") shell("settings put secure accessibility_enabled $enabled")
            else shell("settings delete secure accessibility_enabled")
            inst.uiAutomation
        }
    }
}
