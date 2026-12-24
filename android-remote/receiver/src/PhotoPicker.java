package io.igseek.remote;

import android.view.accessibility.AccessibilityNodeInfo;
import java.util.*;

/** Match only the exact, random name of this camera session. Never select by position. */
final class PhotoPicker {
    final ChatFlow.Screen screen = new ChatFlow.Screen();
    private final String name;
    private AccessibilityNodeInfo target, label;

    PhotoPicker(AccessibilityNodeInfo root, String name) {
        this.name = name;
        screen.picker = true;
        if (!ChatMap.validName(name)) return;
        Set<AccessibilityNodeInfo> rows = new HashSet<>();
        for (AccessibilityNodeInfo item : root.findAccessibilityNodeInfosByText(name)) {
            if (!matches(item)) continue;
            AccessibilityNodeInfo row = clickable(item);
            if (row == null) { screen.matches = 2; return; }
            rows.add(row);
            label = item;
            target = row;
        }
        screen.matches = rows.size();
    }
    private boolean matches(AccessibilityNodeInfo n) {
        return n.isEnabled() && n.isVisibleToUser() && !n.isEditable()
            && (name.equals(String.valueOf(n.getText())) || name.equals(String.valueOf(n.getContentDescription())));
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
