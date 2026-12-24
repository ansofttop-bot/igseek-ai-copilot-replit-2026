package io.igseek.remote;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.hardware.camera2.*;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Size;
import android.view.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.Executor;

/** All camera state lives on the main looper. Disk writes and thumbnails run off it. */
final class RearCamera {
    interface Callback { void done(Uri uri, Bitmap thumbnail); }
    final String filename = "Remote_" + UUID.randomUUID().toString().replace("-", "").substring(0,16) + ".jpg";
    private final Activity host;
    private final TextureView preview;
    private final Executor disk;
    private final Handler loop = new Handler(Looper.getMainLooper());
    private Callback result;
    private CameraDevice device;
    private CameraCaptureSession session;
    private ImageReader reader;
    private Surface surface;
    private int rotation, focusMode, frames;
    private boolean taken;
    private volatile boolean cancelled;

    RearCamera(Activity host, TextureView preview, Executor disk) {
        this.host = host; this.preview = preview; this.disk = disk;
    }
    void start(Callback callback) {
        result = callback;
        loop.postDelayed(() -> finish(null, null), 14500);
        if (preview.isAvailable()) open(preview.getSurfaceTexture());
        else preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h) { open(t); }
            public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h) {}
            public void onSurfaceTextureUpdated(SurfaceTexture t) {}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture t) { finish(null,null); return true; }
        });
    }
    private static long pixels(Size s) { return (long)s.getWidth() * s.getHeight(); }
    private static Size select(Size[] sizes, long max) {
        return Arrays.stream(sizes).filter(s -> pixels(s) <= max)
            .max(Comparator.comparingLong(RearCamera::pixels))
            .orElseGet(() -> Collections.min(Arrays.asList(sizes), Comparator.comparingLong(RearCamera::pixels)));
    }
    private void open(SurfaceTexture texture) {
        if (cancelled) return;
        try {
            CameraManager manager = host.getSystemService(CameraManager.class);
            for (String id : manager.getCameraIdList()) {
                CameraCharacteristics info = manager.getCameraCharacteristics(id);
                if (!Integer.valueOf(CameraCharacteristics.LENS_FACING_BACK)
                        .equals(info.get(CameraCharacteristics.LENS_FACING))) continue;
                StreamConfigurationMap map = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                if (map == null || map.getOutputSizes(ImageFormat.JPEG) == null ||
                        map.getOutputSizes(SurfaceTexture.class) == null) continue;
                Size still = select(map.getOutputSizes(ImageFormat.JPEG), 12500000);
                Size view = select(map.getOutputSizes(SurfaceTexture.class), 1280L * 960);
                int screen = host.getWindowManager().getDefaultDisplay().getRotation() * 90;
                rotation = (info.get(CameraCharacteristics.SENSOR_ORIENTATION) - screen + 360) % 360;
                int[] modes = info.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
                if (modes != null) for (int mode : modes) {
                    if (mode == CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE) { focusMode = mode; break; }
                    if (mode == CaptureRequest.CONTROL_AF_MODE_AUTO) focusMode = mode;
                }
                texture.setDefaultBufferSize(view.getWidth(), view.getHeight());
                float ratio = (float)view.getWidth()/view.getHeight();
                if (rotation % 180 != 0) ratio = 1f/ratio;
                float scale = ratio * preview.getHeight() / preview.getWidth();
                Matrix matrix = new Matrix();
                matrix.setScale(Math.max(scale, 1f), Math.max(1f / scale, 1f),
                    preview.getWidth()/2f, preview.getHeight()/2f);
                preview.setTransform(matrix);
                surface = new Surface(texture);
                reader = ImageReader.newInstance(still.getWidth(), still.getHeight(), ImageFormat.JPEG, 2);
                reader.setOnImageAvailableListener(this::imageReady, loop);
                manager.openCamera(id, new CameraDevice.StateCallback() {
                    public void onOpened(CameraDevice d) {
                        if (cancelled) { d.close(); return; }
                        device = d;
                        configure();
                    }
                    public void onDisconnected(CameraDevice d) { d.close(); finish(null,null); }
                    public void onError(CameraDevice d,int code) { d.close(); finish(null,null); }
                }, loop);
                return;
            }
        } catch (CameraAccessException | RuntimeException ignored) {}
        finish(null,null);
    }
    private void configure() {
        try {
            device.createCaptureSession(Arrays.asList(surface, reader.getSurface()), new CameraCaptureSession.StateCallback() {
                public void onConfigured(CameraCaptureSession s) {
                    if (cancelled || device == null) { s.close(); return; }
                    session = s;
                    try {
                        CaptureRequest.Builder b = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        b.addTarget(surface);
                        b.set(CaptureRequest.CONTROL_AF_MODE, focusMode);
                        session.setRepeatingRequest(b.build(), new CameraCaptureSession.CaptureCallback() {
                            @Override public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest r, TotalCaptureResult frame) {
                                if (taken || cancelled) return;
                                Integer af = frame.get(CaptureResult.CONTROL_AF_STATE);
                                Integer ae = frame.get(CaptureResult.CONTROL_AE_STATE);
                                boolean focused = focusMode == 0 || af == null ||
                                    af == CaptureResult.CONTROL_AF_STATE_FOCUSED_LOCKED ||
                                    af == CaptureResult.CONTROL_AF_STATE_PASSIVE_FOCUSED;
                                if (++frames >= 12 && focused &&
                                    (ae == null || ae != CaptureResult.CONTROL_AE_STATE_SEARCHING)) shoot();
                            }
                        }, loop);
                        if (focusMode == CaptureRequest.CONTROL_AF_MODE_AUTO) {
                            b.set(CaptureRequest.CONTROL_AF_TRIGGER, CaptureRequest.CONTROL_AF_TRIGGER_START);
                            session.capture(b.build(), null, loop);
                        }
                        loop.postDelayed(RearCamera.this::shoot, 2700);
                    } catch (CameraAccessException | RuntimeException e) { finish(null,null); }
                }
                public void onConfigureFailed(CameraCaptureSession s) { finish(null,null); }
            }, loop);
        } catch (CameraAccessException | RuntimeException e) { finish(null,null); }
    }
    private void shoot() {
        if (cancelled || taken || device == null) return;
        taken = true;
        try {
            CaptureRequest.Builder b = device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
            b.addTarget(reader.getSurface());
            b.set(CaptureRequest.CONTROL_AF_MODE, focusMode);
            b.set(CaptureRequest.JPEG_ORIENTATION, rotation);
            b.set(CaptureRequest.JPEG_QUALITY, (byte)94);
            session.capture(b.build(), new CameraCaptureSession.CaptureCallback() {
                @Override public void onCaptureFailed(CameraCaptureSession s, CaptureRequest r, CaptureFailure f) {
                    finish(null,null);
                }
            }, loop);
        } catch (CameraAccessException | RuntimeException e) { finish(null,null); }
    }
    private void imageReady(ImageReader source) {
        if (cancelled || source != reader) return;
        byte[] jpeg;
        try (Image image = source.acquireLatestImage()) {
            if (image == null) return;
            ByteBuffer buf = image.getPlanes()[0].getBuffer();
            jpeg = new byte[buf.remaining()]; buf.get(jpeg);
        } catch (RuntimeException e) { finish(null,null); return; }
        release();
        disk.execute(() -> store(jpeg));
    }
    private void store(byte[] bytes) {
        ContentResolver resolver = host.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Remote");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri uri = null;
        try {
            uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException();
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException();
                out.write(bytes);
            }
            if (cancelled) throw new IOException();
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            if (resolver.update(uri, values, null, null) != 1) throw new IOException();
        } catch (IOException | RuntimeException e) {
            if (uri != null) try { resolver.delete(uri, null, null); } catch (RuntimeException ignored) {}
            loop.post(() -> finish(null,null)); return;
        }
        Uri saved = uri;
        Bitmap thumb = null;
        try { thumb = resolver.loadThumbnail(saved, new Size(640,640), null); }
        catch (IOException | RuntimeException ignored) {}
        Bitmap image = thumb;
        loop.post(() -> finish(saved, image));
    }
    private void release() {
        preview.setSurfaceTextureListener(null);
        if (session != null) { session.close(); session = null; }
        if (device != null) { device.close(); device = null; }
        if (reader != null) { reader.close(); reader = null; }
        if (surface != null) { surface.release(); surface = null; }
    }
    void cancel() { cancelled = true; loop.removeCallbacksAndMessages(null); release(); }
    private void finish(Uri uri, Bitmap thumb) {
        if (cancelled) return;
        cancel();
        result.done(uri,thumb);
    }
}
