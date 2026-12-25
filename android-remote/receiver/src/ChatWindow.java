package io.igseek.remote;

import android.os.Bundle;
import android.graphics.Rect;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.*;
import static io.igseek.remote.Labels.Kind;

/** Reads a fresh accessibility tree on each poll. Never stores nodes past this poll. */
final class ChatWindow {
    final ChatFlow.Screen screen = new ChatFlow.Screen();
    private final EnumMap<Kind,AccessibilityNodeInfo> controls = new EnumMap<>(Kind.class);
    private final Set<AccessibilityNodeInfo> attachments = new HashSet<>();
    private final StringBuilder answer = new StringBuilder();
    private AccessibilityNodeInfo editor, list;
    private final Rect window = new Rect(), chat = new Rect();
    private int scrollAction;
    private boolean ambiguous, ended, responseCopy;
    private int visited, thumbnails;
    private final String filename;
    private boolean image;
    private int genericRemove;
    private AccessibilityNodeInfo imeSend;
    private int imeAction;

    ChatWindow(AccessibilityNodeInfo root) {
        this(root,null);
    }
    ChatWindow(AccessibilityNodeInfo root, String filename) {
        this.filename = filename;
        root.getBoundsInScreen(window);
        visit(root, 0, null);
        if (list == null && editor != null && !screen.read && !controls.containsKey(Kind.COPY)) {
            Rect field = new Rect();
            editor.getBoundsInScreen(field);
            if (field.top > window.top + window.height()/2)
                chat.set(window.left,window.top,window.right,Math.min(field.top,window.bottom));
        }
        screen.scrollable = controls.containsKey(Kind.BOTTOM) || !chat.isEmpty();
        screen.editor = !ambiguous && editor != null;
        screen.attachments = Math.max(attachments.size(), thumbnails);
        if (image && genericRemove > 0) screen.attachments = Math.max(screen.attachments, genericRemove);
        screen.send = controls.containsKey(Kind.SEND) || imeSend != null;
        screen.read = controls.containsKey(Kind.READ);
        screen.copy = screen.prompt ? responseCopy : controls.containsKey(Kind.COPY);
        screen.prior = controls.containsKey(Kind.HISTORY);
        screen.generating |= controls.containsKey(Kind.GENERATING);
        screen.newChat = controls.containsKey(Kind.NEW_CHAT);
        screen.reading = controls.containsKey(Kind.STOP_READ);
        screen.answer = answer.toString().trim();
        screen.ambiguous = ambiguous;
        screen.add = controls.containsKey(Kind.ADD);
        screen.files = controls.containsKey(Kind.FILES);
        if (ambiguous) {
            screen.send = false; screen.read = false; screen.copy = false;
            screen.newChat = false; screen.prior = true;
        }
    }

    // DocumentsUI and some virtual controls advertise ACTION_CLICK independently
    // of View.isClickable(). No coordinate-based tap is needed for those nodes.
    static boolean canClick(AccessibilityNodeInfo node) {
        if (node.isClickable()) return true;
        for (AccessibilityNodeInfo.AccessibilityAction action : node.getActionList())
            if (action.getId() == AccessibilityNodeInfo.ACTION_CLICK) return true;
        return false;
    }
    private void visit(AccessibilityNodeInfo n, int depth, AccessibilityNodeInfo button) {
        if (n == null) return;
        try {
            if (depth > 40 || ++visited > 600) { ambiguous = true; return; }
            if (canClick(n)) button = n;
            if (n.isVisibleToUser()) {
                String text = n.getText() == null ? "" : n.getText().toString().trim();
                String desc = n.getContentDescription() == null ? "" : n.getContentDescription().toString().trim();
                boolean writable = n.isEditable() || n.getActionList().contains(
                    AccessibilityNodeInfo.AccessibilityAction.ACTION_SET_TEXT);
                if (writable) {
                    if (editor != null && !editor.equals(n)) ambiguous = true;
                    if (n.isEnabled()) editor = n;
                    screen.draft = n.isShowingHintText() ? "" : text;
                    if (n.isEnabled()) for (AccessibilityNodeInfo.AccessibilityAction a : n.getActionList()) {
                        if (Labels.kind(a.getLabel()) == Kind.SEND && a.getId() != AccessibilityNodeInfo.ACTION_CLICK) {
                            imeSend = n; imeAction = a.getId();
                        }
                    }
                    // Compose can expose the trailing send icon under the editable node.
                    for (int i=0; i<n.getChildCount() && visited<=600; i++)
                        visit(n.getChild(i),depth+1,null);
                    return;
                }
                Rect box = new Rect();
                n.getBoundsInScreen(box);
                screen.viewport = 31 * screen.viewport + Objects.hash(text,desc,box.top,box.bottom);
                if (n.isEnabled() && box.intersect(window) && box.width() >= window.width()/2 &&
                        box.height() >= window.height()/4 && box.height() > chat.height()) {
                    int action = 0;
                    for (AccessibilityNodeInfo.AccessibilityAction a : n.getActionList()) {
                        if (a.getId() == AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_DOWN.getId()) {
                            action = a.getId(); break;
                        }
                        if (a.getId() == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) action = a.getId();
                    }
                    if (action != 0) {
                        list = n; scrollAction = action; chat.set(box);
                    }
                }
                if (Labels.thinking(text) || Labels.thinking(desc)) screen.generating = true;
                Kind kind = Labels.kind(n.getContentDescription());
                if (kind == Kind.OTHER && n.getChildCount() == 0) kind = Labels.kind(text);
                if (kind == Kind.OTHER && canClick(n)) {
                    for (AccessibilityNodeInfo.AccessibilityAction a : n.getActionList())
                        if (a.getId() == AccessibilityNodeInfo.ACTION_CLICK && Labels.kind(a.getLabel()) != Kind.OTHER)
                            kind = Labels.kind(a.getLabel());
                }
                if (kind == Kind.OTHER) kind = Labels.resource(n.getViewIdResourceName());
                // Some Compose icons expose only a description and bounds.
                if (kind == Kind.SEND && button == null && !desc.isEmpty() && n.isEnabled())
                    button = n;
                if (filename != null) {
                    if (Labels.thumbnail(desc,filename) || Labels.thumbnail(text,filename)) thumbnails++;
                    String label = Labels.normalize(desc.isEmpty() ? text : desc);
                    if (label.matches("image|photo|фото|изображение|фотография")) image = true;
                    if (button != null && label.matches("remove|удалить|убрать")) genericRemove++;
                }
                if (kind == Kind.UPLOADING || "android.widget.ProgressBar".contentEquals(
                        n.getClassName() == null ? "" : n.getClassName())) screen.uploading = true;
                if (kind == Kind.NETWORK_WAIT) screen.networkWait = true;
                if (kind == Kind.UPLOAD_ERROR) screen.uploadError = true;
                if (kind != Kind.OTHER && button != null) {
                    if (kind == Kind.REMOVE) attachments.add(button);
                    if (screen.prompt && answer.length() > 0) {
                        if (kind == Kind.COPY) responseCopy = true;
                        if (kind == Kind.COPY || kind == Kind.READ || kind == Kind.HISTORY) ended = true;
                    }
                    if (button.isEnabled() || kind == Kind.GENERATING || kind == Kind.HISTORY) {
                        AccessibilityNodeInfo old = controls.put(kind, button);
                        if ((kind == Kind.SEND || kind == Kind.READ || kind == Kind.FILES ||
                                kind == Kind.ADD || kind == Kind.NEW_CHAT) && old != null && !old.equals(button))
                            ambiguous = true;
                    }
                } else if ((Labels.prompt(text) || Labels.prompt(desc)) && !insideEditor(n,depth)) {
                    screen.prompt = true;
                } else if (screen.prompt && !ended && n.getChildCount() == 0 &&
                        !String.valueOf(n.getClassName()).endsWith("Button") && !"DeepSeek".equals(text)) {
                    String line = text.isEmpty() && button == null ? desc : text;
                    if (!line.isEmpty() && !Labels.thumbnail(line,filename) && !Labels.responseHeader(line) &&
                            !Labels.thinking(line)) answer.append(line).append('\n');
                }
            }
            for (int i = 0; i < n.getChildCount() && visited <= 600; i++) visit(n.getChild(i),depth+1,button);
        } finally {
            // AccessibilityNodeInfo is not pooled starting with API 33.
            if (android.os.Build.VERSION.SDK_INT < 33 && n != editor && n != list && !controls.containsValue(n)
                    && !attachments.contains(n)) n.recycle();
        }
    }
    private boolean insideEditor(AccessibilityNodeInfo node, int depth) {
        if (editor == null) return false;
        for (int i=0; i<depth; i++) {
            node = node.getParent();
            if (node == null) break;
            if (editor.equals(node)) return true;
        }
        return false;
    }
    Rect swipeArea() { return new Rect(chat); }
    boolean scrollDown() {
        if (ambiguous || screen.read || screen.reading) return false;
        if (click(Kind.BOTTOM)) return true;
        return list != null && list.performAction(scrollAction);
    }
    Rect sendTarget() {
        AccessibilityNodeInfo send = controls.get(Kind.SEND);
        if (ambiguous || send == null || !send.isVisibleToUser() || !send.isEnabled()) return null;
        Rect bounds = new Rect();
        send.getBoundsInScreen(bounds);
        if (bounds.isEmpty() || bounds.width() > 5 * bounds.height() ||
                bounds.height() > 3 * bounds.width()) return null;
        return bounds;
    }
    boolean click(Kind kind) {
        AccessibilityNodeInfo n = controls.get(kind);
        if (!ambiguous && kind == Kind.SEND && n == null && imeSend != null)
            return imeSend.isEnabled() && imeSend.isVisibleToUser() && imeSend.performAction(imeAction);
        return !ambiguous && n != null && n.isVisibleToUser() && n.isEnabled() && n.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }
    boolean fill() {
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, ChatFlow.PROMPT);
        return editor != null && editor.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }
}
