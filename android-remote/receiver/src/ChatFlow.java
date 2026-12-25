package io.igseek.remote;

/** Single-use state machine. No retries after clicking Send, including on an uncertain result. */
final class ChatFlow {
    static final String PROMPT = "реши";
    enum Action { WAIT, NEW_CHAT, OPEN_ADD, OPEN_FILES, PICK_FILE, FILL, SEND, NATIVE, LOCAL, FAIL }
    static final class Screen {
        boolean editor, send, prior, generating, prompt, read, copy, newChat, reading;
        boolean add, files, picker, ambiguous, uploading, uploadError;
        int attachments, matches;
        String draft = "", answer = "";
    }
    final ChatMap map;
    private long sent = -1, stableSince = -1;
    private boolean witnessed, finished, cleared;
    private String previous = "";
    String error;
    ChatFlow(long now) { this(now, true, null); }
    ChatFlow(long now, boolean direct, String name) { map = new ChatMap(now, direct, name); }
    boolean submitted() { return sent >= 0; }

    boolean accepted() { return cleared && witnessed; }

    private Action fail(String message) { finished = true; error = message; return Action.FAIL; }
    Action step(Screen s, long now) {
        if (finished) return Action.WAIT;
        if (!submitted()) {
            Action action = map.step(s, now);
            if (action == Action.FAIL) return fail(map.error);
            if (action == Action.SEND) sent = now;
            return action;
        }
        if (now - sent > 240000) return fail("Не удалось распознать готовый ответ. Проверьте DeepSeek.");
        if (s == null || s.ambiguous || s.picker) { stableSince = -1; return Action.WAIT; }
        if (!s.draft.isEmpty() || s.attachments > 0) {
            if (!cleared && now - sent >= 5000 && PROMPT.equals(s.draft))
                return fail("Запрос остался в поле DeepSeek. Проверьте вложение и сеть.");
            stableSince = -1;
            return Action.WAIT;
        }
        cleared = true;
        if (s.prompt || s.generating || (s.read && s.copy && s.prior)) witnessed = true;
        if (!witnessed || s.generating || s.reading || s.uploading ||
                (!s.read && !((s.copy || s.prior) && s.prompt && !s.answer.isEmpty()))) {
            stableSince = -1; return Action.WAIT;
        }
        if (stableSince < 0 || !previous.equals(s.answer)) {
            previous = s.answer; stableSince = now; return Action.WAIT;
        }
        if (now - stableSince < 2000) return Action.WAIT;
        finished = true;
        return s.read ? Action.NATIVE : Action.LOCAL;
    }

    static final class Repeat {
        private long next;
        private String saved = "";
        void remember(Screen s) { saved = s.answer; }
        void recover(Screen s) {
            if (saved.isEmpty() && s.prompt && !s.ambiguous && !s.generating &&
                    s.draft.isEmpty() && (s.copy || s.read || s.reading)) saved = s.answer;
        }
        String text() { return saved; }
        void clear() { saved = ""; next = Long.MAX_VALUE; }

        // Called only after playback has stopped. A changed render must never replace
        // the original answer or make us click the controls of a different response.
        Action replay(Screen s, boolean sameWindow, long now) {
            if (!due(now)) return Action.WAIT;
            if (s != null && (s.generating || !s.draft.isEmpty() || s.attachments > 0))
                return Action.FAIL;
            if (sameWindow && s != null && !s.ambiguous && s.read && saved.equals(s.answer))
                return Action.NATIVE;
            if (!saved.isEmpty()) return Action.LOCAL;
            return now - next < 15000 ? Action.WAIT : Action.FAIL;
        }
        void started(long now) { next = now + 60000; }
        boolean due(long now) { return now >= next; }
        long remaining(long now) { return Math.max(0, next - now); }
    }

    static int chunk(String text, int start, int max) {
        int end = Math.min(text.length(), start + max);
        if (end < text.length()) {
            int boundary = text.lastIndexOf(' ', end - 1);
            if (boundary > start + max / 2) end = boundary + 1;
            if (Character.isHighSurrogate(text.charAt(end - 1))) end--;
        }
        return end;
    }
}
