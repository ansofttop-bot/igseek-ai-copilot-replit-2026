package io.igseek.remote;

import android.content.Context;
import android.database.*;
import android.net.Uri;
import android.os.*;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import java.io.*;

/** Read-only SAF root, backed by the current MediaStore URI. No path or gallery traversal. */
public final class ShotProvider extends DocumentsProvider {
    static final String AUTHORITY = "io.igseek.receiver.shot";
    private static final String DIR = "current";
    private static final String[] ROOTS = {Root.COLUMN_ROOT_ID, Root.COLUMN_DOCUMENT_ID,
        Root.COLUMN_TITLE, Root.COLUMN_MIME_TYPES, Root.COLUMN_FLAGS};
    private static final String[] DOCS = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE, Document.COLUMN_FLAGS, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED};
    private static volatile Shot current;
    private static final class Shot {
        final String name;
        final Uri uri;
        final long time = System.currentTimeMillis();
        final long size;
        Shot(String name, Uri uri, long size) { this.name = name; this.uri = uri; this.size = size; }
    }

    static void offer(Context c, String name, Uri uri) {
        if (!ChatMap.validName(name) || !"media".equals(uri.getAuthority())) throw new IllegalArgumentException();
        long length = -1;
        try (ParcelFileDescriptor file = c.getContentResolver().openFileDescriptor(uri, "r")) {
            if (file != null) length = file.getStatSize();
        } catch (IOException ignored) {}
        current = new Shot(name,uri,length);
        c.getContentResolver().notifyChange(DocumentsContract.buildRootsUri(AUTHORITY),null);
    }
    static void clear(Context c) {
        if (current == null) return;
        current = null;
        c.getContentResolver().notifyChange(DocumentsContract.buildRootsUri(AUTHORITY),null);
    }
    @Override public boolean onCreate() { return true; }
    @Override public Cursor queryRoots(String[] projection) {
        MatrixCursor cursor = new MatrixCursor(projection == null ? ROOTS : projection);
        Shot s = current;
        if (s != null) cursor.newRow().add(Root.COLUMN_ROOT_ID, DIR)
            .add(Root.COLUMN_DOCUMENT_ID, DIR).add(Root.COLUMN_TITLE, ChatMap.rootTitle(s.name))
            .add(Root.COLUMN_MIME_TYPES, "image/jpeg").add(Root.COLUMN_FLAGS, Root.FLAG_LOCAL_ONLY);
        return cursor;
    }
    private static Shot active(String id) throws FileNotFoundException {
        Shot s = current;
        if (s == null || !(DIR.equals(id) || s.name.equals(id))) throw new FileNotFoundException();
        return s;
    }
    private static Cursor entry(Shot s, boolean directory, String[] projection) {
        MatrixCursor cursor = new MatrixCursor(projection == null ? DOCS : projection);
        MatrixCursor.RowBuilder row = cursor.newRow();
        row.add(Document.COLUMN_DOCUMENT_ID,directory ? DIR : s.name)
           .add(Document.COLUMN_DISPLAY_NAME,directory ? ChatMap.rootTitle(s.name) : s.name)
           .add(Document.COLUMN_MIME_TYPE,directory ? Document.MIME_TYPE_DIR : "image/jpeg")
           .add(Document.COLUMN_FLAGS,0).add(Document.COLUMN_LAST_MODIFIED,s.time);
        if (!directory && s.size >= 0) row.add(Document.COLUMN_SIZE,s.size);
        return cursor;
    }
    @Override public Cursor queryDocument(String id,String[] projection) throws FileNotFoundException {
        return entry(active(id),DIR.equals(id),projection);
    }
    @Override public Cursor queryChildDocuments(String id,String[] projection,String order) throws FileNotFoundException {
        if (!DIR.equals(id)) throw new FileNotFoundException();
        return entry(active(id),false,projection);
    }
    @Override public ParcelFileDescriptor openDocument(String id,String mode,CancellationSignal cancel)
            throws FileNotFoundException {
        Shot s = active(id);
        if (!s.name.equals(id) || !"r".equals(mode)) throw new FileNotFoundException();
        long token = Binder.clearCallingIdentity();
        try { return getContext().getContentResolver().openFileDescriptor(s.uri, "r", cancel); }
        finally { Binder.restoreCallingIdentity(token); }
    }
}
