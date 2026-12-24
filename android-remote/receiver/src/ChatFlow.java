package io.igseek.remote;

/** Single-use state machine. No retries after clicking Send, including on an uncertain result. */
final class ChatFlow {
    static final String PROMPT = "реши";
    enum Action { WAIT, NEW_CHAT, FILL, SEND, NATIVE, LOCAL, FAIL }
    static final class Screen {
        boolean editor, send, prior, generating, prompt, read, copy, newChat, reading;
        int attachments;
        String draft = "", answer = "";
    }
    private final long started;
    private long sent = -1, stableSince = -1;
    private boolean filled, picked, witnessed, finished;
    private String previous = "";
    String error;
    ChatFlow(long now) { started = now; }
    boolean submitted() { return sent >= 0; }

    private Action fail(String message) { finished = true; error = message; return Action.FAIL; }
    Action step(Screen s, long now) {
        if (finished) return Action.WAIT;
        if (!submitted()) {
            if (now - started > 30000) return fail("Не найден новый чат с одним вложением. Проверьте фото в ChatGPT.");
            if (s == null || now - started < 900) return Action.WAIT;
            if (!s.editor && s.newChat && !picked && !s.prior && !s.generating && !s.read && !s.copy && !s.prompt) {
                picked = true;
                return Action.NEW_CHAT;
            }
            if (!s.editor || s.prior || s.read || s.copy || s.generating || s.prompt || s.reading ||
                    s.attachments != 1) return Action.WAIT;
            if (!s.draft.isEmpty() && !PROMPT.equals(s.draft))
                return fail("В поле есть другой текст. Отправка отменена.");
            if (s.draft.isEmpty()) {
                if (filled) return Action.WAIT;
                filled = true;
                return Action.FILL;
            }
            if (!s.send) return Action.WAIT;
            sent = now;
            return Action.SEND;
        }
        if (now - sent > 240000) return fail("Не удалось распознать готовый ответ. Проверьте ChatGPT.");
        if (s == null) return Action.WAIT;
        if (s.prompt || s.generating) witnessed = true;
        if (!witnessed || s.generating || s.reading || !s.draft.isEmpty() || s.attachments > 0 ||
                (!s.read && !(s.copy && s.prompt && !s.answer.isEmpty()))) {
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
        void started(long now) { next = now + 60000; }
        boolean due(long now, boolean speaking) { return !speaking && now >= next; }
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
