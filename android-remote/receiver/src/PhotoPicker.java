package io.igseek.remote;

import android.view.accessibility.AccessibilityNodeInfo;
import java.util.*;

/** Match only the exact, random name of this camera session. Never select by position. */
final class PhotoPicker {
    final ChatFlow.Screen screen = new ChatFlow.Screen();
    private final String name;
    private AccessibilityNodeInfo target, label, list;
    private final Set<AccessibilityNodeInfo> rows = new HashSet<>();
    private int visited;
    private boolean conflict;
    static final class Layout {
        private long since = -1;
        private boolean tried;
        boolean switchIfNeeded(PhotoPicker view, long now) {
            if (since < 0) since = now;
            if (tried || now - since < 1000 || view.screen.matches != 0 || view.list == null) return false;
            tried = true;
            return view.list.performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
    }

    PhotoPicker(AccessibilityNodeInfo root, String name) {
        this.name = name;
        screen.picker = true;
        if (!ChatMap.validName(name)) return;
        visit(root, 0);
        screen.matches = conflict ? 2 : rows.size();
    }
    private void visit(AccessibilityNodeInfo n, int depth) {
        if (n == null) return;
        if (++visited > 500 || depth > 32) { conflict = true; return; }
        if (n.isVisibleToUser() && n.isEnabled() && !n.isEditable()) {
            if (matches(n)) {
                AccessibilityNodeInfo row = clickable(n);
                if (row != null) {
                    rows.add(row);
                    label = n;
                    target = row;
                } else conflict = true;
            }
            String id = n.getViewIdResourceName();
            if (Labels.listView(n.getContentDescription()) ||
                    (id != null && id.endsWith(":id/menu_list"))) {
                AccessibilityNodeInfo option = clickable(n);
                if (option != null && option.equals(n)) list = option;
            }
        }
        for (int i=0; i<n.getChildCount() && visited <= 500; i++) visit(n.getChild(i),depth+1);
    }
    private boolean matches(AccessibilityNodeInfo n) {
        return n.isEnabled() && n.isVisibleToUser() && !n.isEditable()
            && (name.equals(String.valueOf(n.getText())) || Labels.fileDescription(n.getContentDescription(),name));
    }
    private static AccessibilityNodeInfo clickable(AccessibilityNodeInfo n) {
        for (int i = 0; i < 5 && n != null; i++, n = n.getParent()) {
            if (n.isScrollable() || n.isEditable() || !n.isEnabled()) return null;
            if (n.isClickable() && n.isVisibleToUser()) return n;
        }
        return null;
    }
    boolean select() {
        return screen.matches == 1 && label.refresh() && matches(label)
            && target.equals(clickable(label)) && target.performAction(AccessibilityNodeInfo.ACTION_CLICK);
    }
}
