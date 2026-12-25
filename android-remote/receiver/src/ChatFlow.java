package io.igseek.remote;

/** Single-use state machine. No retries after clicking Send, including on an uncertain result. */
final class ChatFlow {
    static final String PROMPT = "Реши упражнения на фотографии. Используй ТОЛЬКО обычный текст без сложных оформлений. Если в задаче несколько действий, распиши поочерёдно. При этом не создавай гигантский текст.";
    enum Action { WAIT, SCROLL, NEW_CHAT, OPEN_ADD, OPEN_FILES, PICK_FILE, FILL, SEND, NATIVE, LOCAL, FAIL }
    static final class Screen {
        boolean editor, send, prior, generating, prompt, read, copy, newChat, reading;
        boolean add, files, picker, ambiguous, uploading, networkWait, uploadError;
        boolean scrollable;
        int viewport;
        int attachments, matches;
        String draft = "", answer = "";
    }
    // A finite search per playback. Wait for the list animation before inspecting it again.
    static final class Seek {
        private int steps, unchanged, last;
        private long settle;
        void reset() { steps = unchanged = 0; settle = 0; }
        Action next(Screen s, long now) {
            if (s.read || s.reading || s.generating || s.ambiguous || s.uploading ||
                    s.picker || !s.draft.isEmpty() || s.attachments != 0) return null;
            if (now < settle) return Action.WAIT;
            if (!s.scrollable || steps >= 18) return null;
            if (steps > 0 && last == s.viewport) {
                if (++unchanged >= 2) return null;
            } else unchanged = 0;
            last = s.viewport;
            steps++;
            settle = now + 600;
            return Action.SCROLL;
        }
    }
    private final Seek seek = new Seek();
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
        if (s == null || s.ambiguous || s.picker) { stableSince = -1; return Action.WAIT; }
        if (s.networkWait || !s.draft.isEmpty() || s.attachments > 0) {
            // Even a long wait after Send does not authorize another click.
            stableSince = -1;
            return Action.WAIT;
        }
        cleared = true;
        if (s.prompt || s.generating || (s.read && s.copy && s.prior)) witnessed = true;
        if (s.generating) seek.reset();
        if (witnessed) {
            Action motion = seek.next(s,now);
            if (motion != null) { stableSince = -1; return motion; }
        }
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
        private final Seek seek = new Seek();
        static final long INTERVAL = 135_000L;
        private long next = Long.MAX_VALUE;
        private long retryAt;
        private String saved = "";
        void remember(Screen s) { saved = s.answer; }
        void recover(Screen s) {
            if (saved.isEmpty() && s.prompt && !s.ambiguous && !s.generating &&
                    s.draft.isEmpty() && (s.copy || s.read || s.reading)) saved = s.answer;
        }
        String text() { return saved; }
        void clear() { saved = ""; next = Long.MAX_VALUE; retryAt = 0; seek.reset(); }

        // Start finding an offscreen control early, without triggering audio before the deadline.
        boolean prepare(Screen s, boolean sameWindow, long now) {
            return sameWindow && !due(now) && remaining(now) <= 12000 && now >= retryAt
                && seek.next(s,now) == Action.SCROLL;
        }

        // Called only after playback has stopped. A changed render must never replace
        // the original answer or make us click the controls of a different response.
        Action replay(Screen s, boolean sameWindow, long now) {
            if (!due(now) || now < retryAt) return Action.WAIT;
            if (s != null && (s.generating || !s.draft.isEmpty() || s.attachments > 0))
                return Action.FAIL;
            if (sameWindow && s != null) {
                // A long reply can hide its prompt until the app redraws it.
                if (s.read && s.prompt) recover(s);
                Action motion = seek.next(s,now);
                if (motion != null) return motion;
            }
            if (sameWindow && s != null && !s.ambiguous && s.read && saved.equals(s.answer))
                return Action.NATIVE;
            if (!saved.isEmpty()) return Action.LOCAL;
            // A temporary missing button must not terminate an otherwise valid cycle.
            if (now - next >= 15000) retry(now);
            return Action.WAIT;
        }
        void started(long now) { seek.reset(); retryAt = 0; next = now + INTERVAL; }
        void retry(long now) { seek.reset(); retryAt = now + 3000; next = retryAt; }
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
