package io.igseek.remote;

import static io.igseek.remote.ChatFlow.Action.*;
import io.igseek.remote.ChatFlow.Action;
import io.igseek.remote.ChatFlow.Screen;

/** One instance per photo. Transitions consume UI observations, never screen coordinates. */
final class ChatMap {
    enum Stage { OPEN, NEW, MENU, PICKER, RETURN, COMPOSE, SENT, FAILED }
    static final String CHAT = "com.deepseek.chat";
    static final String FILES = "com.android.documentsui";
    static final String GOOGLE_FILES = "com.google.android.documentsui";
    static boolean documents(String pkg) { return FILES.equals(pkg) || GOOGLE_FILES.equals(pkg); }
    static String rootTitle(String name) {
        if (!validName(name)) throw new IllegalArgumentException();
        return "Remote " + name.substring(7,15);
    }
    static boolean validName(String name) {
        return name != null && name.matches("Remote_[a-f0-9]{16}\\.jpg");
    }

    private final long started;
    private final boolean direct;
    private final boolean canPick;
    private long entered, readySince = -1;
    private boolean filled, openedNew, awaitingUpload;
    boolean awaitingUpload() { return awaitingUpload; }
    private String missing;
    private Stage stage = Stage.OPEN;
    String error;

    ChatMap(long now, boolean direct, String filename) {
        this.started = this.entered = now;
        this.direct = direct;
        this.canPick = validName(filename);
    }

    Stage stage() { return stage; }
    boolean expectsPicker() { return stage == Stage.PICKER; }
    private Action go(Stage next, Action action, long now) {
        stage = next;
        entered = now;
        return action;
    }
    private Action fail(String message) {
        error = message;
        stage = Stage.FAILED;
        return FAIL;
    }
    private String timeout() {
        if (missing != null) return missing;
        switch (stage) {
            case MENU: return "В меню DeepSeek нет пункта «Документ» или «Файлы».";
            case PICKER: return "В системном окне нет снимка с нужным именем.";
            case RETURN: return "DeepSeek не подтвердил добавление выбранного снимка.";
            case COMPOSE: return "Вложение или кнопка отправки не готовы.";
            default: return "Не распознан новый чат с фото или кнопкой вложений.";
        }
    }

    Action step(Screen s, long now) {
        if (stage == Stage.SENT || stage == Stage.FAILED) return WAIT;
        // Only navigation has a deadline. DeepSeek may take arbitrarily long to
        // upload the selected image, enable Send or clear the submitted draft.
        if (stage == Stage.RETURN || stage == Stage.COMPOSE ||
                (stage == Stage.OPEN && direct && s != null && !s.picker &&
                 (s.uploading || s.networkWait || s.attachments > 0 || ChatFlow.PROMPT.equals(s.draft))))
            awaitingUpload = true;
        if (!awaitingUpload && now - started > 30000) return fail(timeout());
        if (s == null || !s.send || s.networkWait || s.uploading || s.generating || s.reading ||
                !ChatFlow.PROMPT.equals(s.draft) || s.prior || s.read || s.copy || s.prompt)
            readySince = -1;
        if (s == null || now - started < 900) return WAIT;
        if (s.picker) {
            if (!expectsPicker()) return WAIT;
            if (s.matches > 1) return fail("Найдено несколько одноимённых файлов.");
            if (s.matches == 1) return go(Stage.RETURN, PICK_FILE, now);
            return WAIT;
        }
        if (s.ambiguous) return fail("Несколько подходящих элементов. Отправка отменена.");
        if (s.uploadError) return fail("DeepSeek не смог загрузить фото или распознать текст.");
        if (s.attachments > 1) return fail("Больше одного вложения. Отправка отменена.");
        if (!s.draft.isEmpty() && !ChatFlow.PROMPT.equals(s.draft))
            return fail("В поле есть другой текст. Отправка отменена.");
        missing = null;
        if (s.uploading || s.networkWait) return WAIT;
        if (s.generating || s.reading) return WAIT;
        if (expectsPicker()) return WAIT; // A cancelled or unrecognized picker is never a successful selection.
        boolean history = s.prior || s.read || s.copy || s.prompt;
        if (stage == Stage.OPEN && !openedNew && s.newChat && s.attachments == 0 &&
                s.draft.isEmpty() && ((!s.editor && !history) || (!direct && history))) {
            openedNew = true;
            return go(Stage.NEW, NEW_CHAT, now);
        }
        if (history) { missing = "Откройте новый пустой чат в DeepSeek."; return WAIT; }
        if (stage == Stage.MENU) {
            if (s.attachments != 0) return fail("Фото появилось во время выбора. Проверьте вложения.");
            if (s.files) return go(Stage.PICKER, OPEN_FILES, now);
            return WAIT;
        }
        if (s.files && !s.add && !direct && stage != Stage.RETURN && stage != Stage.COMPOSE &&
                canPick && s.editor && s.attachments == 0 && s.draft.isEmpty() && now - entered >= 1200)
            return go(Stage.PICKER, OPEN_FILES, now);
        if (!s.editor) { missing = "Не видно поля ввода DeepSeek."; return WAIT; }
        if (s.attachments == 0) {
            missing = "В поле DeepSeek не распознано вложение фото.";
            // A direct ACTION_SEND already supplied our JPEG and prompt. Some Compose
            // versions expose the draft and Send, but no separate thumbnail node.
            if (direct && canPick && stage == Stage.OPEN && ChatFlow.PROMPT.equals(s.draft)) {
                if (!s.send) { missing = "Не видна активная кнопка «Отправить»."; return WAIT; }
                if (readySince < 0) readySince = now;
                if (now - readySince >= 2000) return go(Stage.SENT, SEND, now);
                return WAIT;
            }
            if (stage == Stage.RETURN || stage == Stage.COMPOSE || awaitingUpload) return WAIT;
            // Allow direct shares to settle before adding anything ourselves.
            if (s.add && now - entered >= (direct ? 4500 : 1200)) {
                if (!canPick) return fail("Не удалось проверить имя сохранённого снимка.");
                return go(Stage.MENU, OPEN_ADD, now);
            }
            return WAIT;
        }
        if (!direct && stage != Stage.RETURN && stage != Stage.COMPOSE)
            return fail("В открытом чате уже есть вложение. Отправка отменена.");
        if (stage != Stage.COMPOSE) go(Stage.COMPOSE, WAIT, now);
        if (s.draft.isEmpty()) {
            if (filled) return WAIT;
            filled = true;
            return FILL;
        }
        if (!s.send) { missing = "Не распознана активная кнопка «Отправить»."; return WAIT; }
        return go(Stage.SENT, SEND, now);
    }
}
