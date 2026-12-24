package io.igseek.remote;

import android.os.Bundle;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.*;
import static io.igseek.remote.Labels.Kind;

/** Reads a fresh accessibility tree on each poll. Never stores nodes past this poll. */
final class ChatWindow {
    final ChatFlow.Screen screen = new ChatFlow.Screen();
    private final EnumMap<Kind,AccessibilityNodeInfo> controls = new EnumMap<>(Kind.class);
    private final Set<AccessibilityNodeInfo> attachments = new HashSet<>();
    private final StringBuilder answer = new StringBuilder();
    private AccessibilityNodeInfo editor;
    private boolean ambiguous, ended, responseCopy;
    private int visited;

    ChatWindow(AccessibilityNodeInfo root) {
        visit(root, 0, null);
        screen.editor = !ambiguous && editor != null;
        screen.attachments = attachments.size();
        screen.send = controls.containsKey(Kind.SEND);
        screen.read = controls.containsKey(Kind.READ);
        screen.copy = screen.prompt ? responseCopy : controls.containsKey(Kind.COPY);
        screen.prior = controls.containsKey(Kind.HISTORY);
        screen.generating = controls.containsKey(Kind.GENERATING);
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
                if (n.isEditable()) {
                    if (editor != null && !editor.equals(n)) ambiguous = true;
                    if (n.isEnabled()) editor = n;
                    screen.draft = n.isShowingHintText() ? "" : text;
                    return;
                }
                Kind kind = Labels.kind(n.getContentDescription());
                if (kind == Kind.OTHER && n.getChildCount() == 0) kind = Labels.kind(text);
                if (kind == Kind.OTHER && button != null && text.isEmpty() && n.getContentDescription() == null)
                    kind = Labels.resource(n.getViewIdResourceName());
                if (kind == Kind.UPLOADING || "android.widget.ProgressBar".contentEquals(
                        n.getClassName() == null ? "" : n.getClassName())) screen.uploading = true;
                if (kind == Kind.UPLOAD_ERROR) screen.uploadError = true;
                if (kind != Kind.OTHER && button != null) {
                    if (kind == Kind.REMOVE) attachments.add(button);
                    if (screen.prompt && answer.length() > 0) {
                        if (kind == Kind.COPY) responseCopy = true;
                        if (kind == Kind.COPY || kind == Kind.READ) ended = true;
                    }
                    if (button.isEnabled() || kind == Kind.GENERATING || kind == Kind.HISTORY) {
                        AccessibilityNodeInfo old = controls.put(kind, button);
                        if ((kind == Kind.SEND || kind == Kind.READ || kind == Kind.FILES ||
                                kind == Kind.ADD || kind == Kind.NEW_CHAT) && old != null && !old.equals(button))
                            ambiguous = true;
                    }
                } else if (text.equals(ChatFlow.PROMPT) || text.equals("Вы сказали: реши") || text.equals("You said: реши")) {
                    screen.prompt = true;
                } else if (screen.prompt && !ended && !text.isEmpty() && n.getChildCount() == 0 &&
                        !String.valueOf(n.getClassName()).endsWith("Button") && !"ChatGPT".equals(text)) {
                    answer.append(text).append('\n');
                }
            }
            for (int i = 0; i < n.getChildCount() && visited <= 600; i++) visit(n.getChild(i),depth+1,button);
        } finally {
            // AccessibilityNodeInfo is not pooled starting with API 33.
            if (android.os.Build.VERSION.SDK_INT < 33 && n != editor && !controls.containsValue(n)
                    && !attachments.contains(n)) n.recycle();
        }
    }
    boolean click(Kind kind) {
        AccessibilityNodeInfo n = controls.get(kind);
        return !ambiguous && n != null && n.isVisibleToUser() && n.isEnabled() && n.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }
    boolean fill() {
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, ChatFlow.PROMPT);
        return editor != null && editor.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }
}
