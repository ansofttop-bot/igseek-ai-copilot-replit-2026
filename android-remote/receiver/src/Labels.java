package io.igseek.remote;

import java.util.Locale;
import java.util.regex.Pattern;

/** Intentionally narrow. Only accessibility labels on controls are eligible for actions. */
final class Labels {
    enum Kind { REMOVE, SEND, READ, STOP_READ, GENERATING, COPY, HISTORY, NEW_CHAT, OTHER }
    static String normalize(CharSequence value) {
        return value == null ? "" : value.toString().trim().toLowerCase(Locale.ROOT).replace('ё','е');
    }
    private static final Pattern REMOVE = Pattern.compile(
        "(?:remove|delete) (?:attached )?(?:attachment|image|photo|file|upload)(?: [0-9]+)?|" +
        "(?:удалить|убрать) (?:прикрепленн(?:ое|ый|ую) )?(?:вложение|изображение|фото|фотографию|файл)(?: [0-9]+)?");
    static Kind kind(CharSequence raw) {
        String text = normalize(raw);
        if (REMOVE.matcher(text).matches()) return Kind.REMOVE;
        switch (text) {
            case "send": case "send message": case "send prompt": case "submit":
            case "отправить": case "отправить сообщение": case "отправить запрос": return Kind.SEND;
            case "read aloud": case "read out loud": case "read response aloud":
            case "прочитать вслух": case "читать вслух": case "озвучить":
            case "озвучить ответ": case "прочесть вслух": case "прослушать": return Kind.READ;
            case "stop reading": case "stop reading aloud": case "pause reading":
            case "pause playback": case "остановить чтение": case "остановить чтение вслух": case "остановить озвучивание":
            case "приостановить чтение": case "приостановить воспроизведение": return Kind.STOP_READ;
            case "stop": case "stop generating": case "stop response": case "stop streaming":
            case "остановить": case "остановить генерацию": case "остановить ответ": return Kind.GENERATING;
            case "copy": case "copy response": case "copy message":
            case "копировать": case "скопировать": case "копировать ответ":
            case "скопировать ответ": case "копировать сообщение": return Kind.COPY;
            case "good response": case "bad response": case "edit message":
            case "хороший ответ": case "плохой ответ": case "изменить сообщение": return Kind.HISTORY;
            case "новый чат": case "new chat": case "start a new chat": case "начать новый чат": return Kind.NEW_CHAT;
            default: return Kind.OTHER;
        }
    }
}
