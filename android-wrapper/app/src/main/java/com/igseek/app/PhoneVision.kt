package com.igseek.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Display
import androidx.annotation.RequiresApi
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.roundToInt

/** A session-local, window-relative scene. No pixel buffer leaves Android.
 * Rectangles are in thousandths of the captured window, never the whole display. */
internal object PhoneVision {
    private val worker by lazy { Executors.newSingleThreadExecutor() }
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private val reader by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
    // A single in-memory fingerprint allows a new capture of identical pixels to
    // reuse local OCR. Never cache a bitmap or share a result between sessions.
    internal class Cache {
        private var key:ByteArray?=null
        private var scene:PhoneScreen?=null
        fun match(bytes:ByteArray,id:Int,rect:Rect):PhoneScreen? =
            scene?.takeIf { it.window==id && it.visual==rect && bytes.contentEquals(key) }
        fun set(bytes:ByteArray,value:PhoneScreen?) { key=bytes;scene=value }
    }

    private val colors = listOf("", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink")
    private val privateLabel = Regex("""(?iu)pass.?word|passcode|логин|войти|sign.?in|log.?in|email|@|(?:\d[ -]?){6,}|токен|security code|код доступа|billing|checkout|bank|wallet|payment|оплат|кошел[её]к|баланс карты|credit card|двухфактор|captcha|секрет|private key|разрешени|permission|allow access""")
    fun restricted(s:String) = PhoneScreen.sensitive(0,s) || privateLabel.containsMatchIn(s)

    private fun zone(label:String, role:String, rect:Rect) =
        PhoneRow(label,role,listOf("gesture"),rect,null,"visual",null)

    // Flood fill saturated regions at low resolution. Treat the result as
    // geometry, never as a guessed button name, enemy or completion signal.
    fun regions(image: Bitmap):List<PhoneRow> {
        val w=144
        val h=(image.height.toLong()*w/image.width).toInt().coerceIn(48,256)
        val a=IntArray(w*h)
        val small=Bitmap.createScaledBitmap(image,w,h,false)
        small.getPixels(a,0,w,0,0,w,h)
        if (small !== image) small.recycle()
        val hsv=FloatArray(3)
        for (i in a.indices) {
            android.graphics.Color.colorToHSV(a[i],hsv)
            val hue=hsv[0]
            a[i]=when {
                hsv[1]<0.50f || hsv[2]<0.42f -> 0
                hue<15 || hue>=345 -> 1
                hue<42 -> 2
                hue<72 -> 3
                hue<160 -> 4
                hue<202 -> 5
                hue<260 -> 6
                hue<295 -> 7
                else -> 8
            }
        }
        val queue=IntArray(a.size)
        val boxes=mutableListOf<Pair<Int,PhoneRow>>()
        for (i in a.indices) {
            val c=a[i]
            if (c==0) continue
            var head=0
            var tail=0
            var l=w
            var t=h
            var r=0
            var b=0
            fun add(j:Int) { if (a[j]==c) { a[j]=0;queue[tail++]=j } }
            add(i)
            while (head<tail) {
                val p=queue[head++]
                val x=p%w
                val y=p/w
                l=minOf(l,x);r=maxOf(r,x+1);t=minOf(t,y);b=maxOf(b,y+1)
                if (x>0) add(p-1)
                if (x+1<w) add(p+1)
                if (y>0) add(p-w)
                if (y+1<h) add(p+w)
            }
            val area=(r-l)*(b-t)
            if (tail<18 || area>a.size/3 || r-l<3 || b-t<3 || tail*5<area) continue
            val kind=when {
                (r-l)>3*(b-t) -> "horizontal bar"
                (b-t)>3*(r-l) -> "vertical bar"
                tail*10>=area*9 -> "rectangle"
                else -> "region"
            }
            boxes.add(tail to zone(colors[c]+" "+kind,"VisualShape",Rect(l*1000/w,t*1000/h,r*1000/w,b*1000/h)))
        }
        return boxes.sortedByDescending { it.first }.take(22).map { it.second }
    }

    // On flat graphical surfaces a new frame often contains only moving
    // solid objects. Prove that all foreground pixels form large, filled
    // spans with no interior detail. Any fine edge, glyph, texture or gradient
    // uses OCR. This path exports geometry only, never text or automatic taps.
    fun plainGraphics(image:Bitmap):Boolean {
        val w=image.width
        val h=image.height
        if(minOf(w,h)<100)return false
        val a=IntArray(w*h)
        image.getPixels(a,0,w,0,0,w,h)
        val background=a[0]
        val minSize=minOf(w,h)/10
        var bands=0
        var height=0
        for(y in 0 until h) {
            val end=(y+1)*w
            var x=y*w
            var spans=0
            while(x<end) {
                if(a[x]==background) { x++;continue }
                val first=x
                while(x<end&&a[x]!=background)x++
                if(x-first<minSize||++spans>8)return false
                // Allow a one-pixel blended edge after bitmap scaling.
                val fill=a[first+1]
                for(j in first+2 until x-1)if(a[j]!=fill)return false
            }
            if(spans>0)height++
            else if(height!=0) {
                if(height<minSize||++bands>8)return false
                height=0
            }
        }
        return height==0&&bands>0
    }

    private fun analyze(bitmap: Bitmap, window:Int, bounds:Rect, done:(PhoneScreen?)->Unit) {
        val spots=regions(bitmap)
        if(spots.isNotEmpty()&&plainGraphics(bitmap)){
            bitmap.recycle()
            val surface=zone("Canvas","VisualCanvas",Rect(0,0,1000,1000))
            main.post { done(PhoneScreen(window,spots+surface,bounds)) }
            return
        }
        val w=bitmap.width
        val h=bitmap.height
        reader.process(InputImage.fromBitmap(bitmap,0)).addOnCompleteListener(worker) { task ->
            val scene=runCatching {
                if (!task.isSuccessful) return@runCatching null
                val lines=task.result.textBlocks.flatMap { it.lines }.filterNot {
                    it.text.trim().matches(Regex("""(?i)UID[ :#-]*[0-9]{6,16}"""))
                }
                if (restricted(lines.joinToString("\n") { it.text })) return@runCatching null
                val labels=lines.mapNotNull { line ->
                    val box=line.boundingBox ?: return@mapNotNull null
                    val text=PhoneScreen.clean(line.text)
                    if (text.length<2 || box.isEmpty) return@mapNotNull null
                    val rect=Rect(box.left.coerceIn(0,w)*1000/w,box.top.coerceIn(0,h)*1000/h,
                        box.right.coerceIn(0,w)*1000/w,box.bottom.coerceIn(0,h)*1000/h)
                    if (rect.isEmpty) null else zone(text,"VisualText",rect)
                }.take(40)
                val surface=zone("Canvas","VisualCanvas",Rect(0,0,1000,1000))
                PhoneScreen(window,labels+spots+surface,bounds)
            }.getOrNull()
            bitmap.recycle()
            main.post { done(scene) }
        }
    }

    @RequiresApi(34)
    fun capture(service:PhoneAppService, owner:PhoneAppSession, window:Int, bounds:Rect,
                done:(PhoneScreen?)->Unit) {
        val start=SystemClock.elapsedRealtime()
        var completed=false
        fun finish(value:PhoneScreen?) {
            if (completed) return
            completed=true
            done(value?.takeIf { service.visualWindow(owner,window)==bounds })
        }
        val cache=service.visionCache
        val limit=Runnable { finish(null) }
        main.postDelayed(limit,9000)
        fun attempt() {
            if (completed || service.visualWindow(owner,window)!=bounds) { finish(null);return }
            runCatching {
                service.takeScreenshotOfWindow(window,worker,object: AccessibilityService.TakeScreenshotCallback {
                    override fun onFailure(errorCode:Int) {
                        main.post {
                            if (errorCode==AccessibilityService.ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT &&
                                SystemClock.elapsedRealtime()-start<1600) main.postDelayed({attempt()},175)
                            else finish(null)
                        }
                    }
                    override fun onSuccess(result:AccessibilityService.ScreenshotResult) {
                        val image=runCatching {
                            result.hardwareBuffer.use { buffer ->
                                val hw=Bitmap.wrapHardwareBuffer(buffer,result.colorSpace) ?: return@use null
                                try {
                                    // Never assume offsets for a cropped, inset or rotated buffer.
                                    if (hw.width!=bounds.width() || hw.height!=bounds.height()) return@use null
                                    val scale=minOf(1f,640f/maxOf(hw.width,hw.height))
                                    val resized=Bitmap.createScaledBitmap(hw,(hw.width*scale).roundToInt(),
                                        (hw.height*scale).roundToInt(),true)
                                    try { resized.copy(Bitmap.Config.ARGB_8888,false) }
                                    finally { if (resized!==hw) resized.recycle() }
                                } finally { hw.recycle() }
                            }
                        }.getOrNull()
                        if (image==null) { main.post { finish(null) };return }
                        runCatching {
                            val data=java.nio.ByteBuffer.allocate(image.byteCount)
                            image.copyPixelsToBuffer(data)
                            val bytes=java.security.MessageDigest.getInstance("SHA-256").digest(data.array())
                            val acquired=SystemClock.elapsedRealtime()-start
                            main.post {
                                if(completed) { image.recycle();return@post }
                                fun complete(scene:PhoneScreen?,hit:Boolean) {
                                    if(completed)return
                                    main.removeCallbacks(limit)
                                    if((service.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)!=0) android.util.Log.i("IGseekVisionTest",
                                        "captureMs=$acquired totalScanMs="+(SystemClock.elapsedRealtime()-start)+" cache=$hit")
                                    if(scene!=null)cache.set(bytes,scene)
                                    finish(scene)
                                }
                                val same=cache.match(bytes,window,bounds)
                                if(same!=null) { image.recycle();complete(same,true) }
                                else worker.execute {
                                    runCatching { analyze(image,window,bounds) { complete(it,false) } }
                                        .onFailure { image.recycle();main.post { finish(null) } }
                                }
                            }
                        }.onFailure { image.recycle();main.post { finish(null) } }
                    }
                })
            }.onFailure { finish(null) }
        }
        attempt()
    }

    // Exact OCR and spatially stable targets. Action ids are never carried
    // between scenes. A changed prompt or an extra dialog invalidates review.
    fun agrees(old:PhoneScreen, fresh:PhoneScreen):Boolean {
        if(old.window!=fresh.window || old.visual==null || old.visual!=fresh.visual) return false
        val left=old.rows.filter { it.role=="VisualText" }
        val right=fresh.rows.filter { it.role=="VisualText" }
        return left.size==right.size && left.zip(right).all { (a,b) ->
            a.label==b.label && abs(a.bounds.centerX()-b.bounds.centerX())<16 &&
                abs(a.bounds.centerY()-b.bounds.centerY())<16
        }
    }
}

internal data class PhoneStroke(val x:Int,val y:Int,val u:Int,val v:Int)
internal data class PhoneGesture(val id:Int,val ms:Int,val paths:List<PhoneStroke>) {
    val description:String get() = paths.joinToString(" + ") {
        "("+it.x+", "+it.y+") → ("+it.u+", "+it.v+")"
    }+" · "+ms+" мс"

    fun grounded(scene:PhoneScreen):Boolean {
        if (scene.visual==null || id !in scene.rows.indices) return false
        val anchor=scene.rows[id]
        return "gesture" in anchor.actions && anchor.bounds.contains(paths.first().x,paths.first().y)
    }

    fun stable(old:PhoneScreen,new:PhoneScreen):Boolean {
        if(!PhoneVision.agrees(old,new) || !grounded(old)) return false
        val row=old.rows[id]
        if(row.role=="VisualCanvas" || paths.size>1)
            return old.rows==new.rows
        return new.rows.count { it.role==row.role && it.label==row.label &&
            it.bounds.contains(paths.first().x,paths.first().y) &&
            abs(it.bounds.centerX()-row.bounds.centerX())<20 &&
            abs(it.bounds.centerY()-row.bounds.centerY())<20 }==1
    }

    @RequiresApi(34)
    fun build(bounds:Rect, forbidden:List<Rect>):GestureDescription? {
        if (paths.size>GestureDescription.getMaxStrokeCount() || ms>GestureDescription.getMaxGestureDuration()) return null
        val builder=GestureDescription.Builder().setDisplayId(Display.DEFAULT_DISPLAY)
        fun x(n:Int) = bounds.left + n*bounds.width()/1000f
        fun y(n:Int) = bounds.top + n*bounds.height()/1000f
        for (p in paths) {
            val area=Rect(x(minOf(p.x,p.u)).toInt(),y(minOf(p.y,p.v)).toInt(),
                x(maxOf(p.x,p.u)).toInt()+1,y(maxOf(p.y,p.v)).toInt()+1)
            if (!bounds.contains(area) || forbidden.any { Rect.intersects(it,area) }) return null
            val path=Path().apply {
                moveTo(x(p.x),y(p.y))
                if (p.x!=p.u || p.y!=p.v) lineTo(x(p.u),y(p.v))
            }
            builder.addStroke(GestureDescription.StrokeDescription(path,0,ms.toLong()))
        }
        return builder.build()
    }

    companion object {
        fun parse(json:JSONObject,scene:PhoneScreen):PhoneGesture? {
            if(json.length()!=4 || json.opt("op")!="gesture")return null
            val id=json.opt("id") as? Int ?: return null
            val ms=json.opt("ms") as? Int ?: return null
            val array=json.optJSONArray("paths") ?: return null
            if (ms !in 45..1500 || array.length() !in 1..2) return null
            val paths=mutableListOf<PhoneStroke>()
            for(i in 0 until array.length()) {
                val p=array.optJSONArray(i) ?: return null
                if (p.length()!=4 || (0..3).any { p.opt(it) !is Int || p.optInt(it) !in 25..975 }) return null
                paths.add(PhoneStroke(p.getInt(0),p.getInt(1),p.getInt(2),p.getInt(3)))
            }
            if (paths.size==2 && paths[0].x==paths[1].x && paths[0].y==paths[1].y) return null
            return PhoneGesture(id,ms,paths).takeIf { it.grounded(scene) }
        }
    }
}
