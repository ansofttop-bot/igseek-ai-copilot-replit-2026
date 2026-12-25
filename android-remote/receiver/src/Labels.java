package io.igseek.remote;

import java.util.Locale;
import java.util.regex.Pattern;

/** Intentionally narrow. Only accessibility labels on controls are eligible for actions. */
final class Labels {
    enum Kind { BOTTOM, REMOVE, SEND, READ, STOP_READ, GENERATING, COPY, HISTORY, NEW_CHAT, ADD, FILES, UPLOADING, NETWORK_WAIT, UPLOAD_ERROR, OTHER }
    static String normalize(CharSequence value) {
        return value == null ? "" : value.toString().trim().toLowerCase(Locale.ROOT).replace('ё','е')
            .replace('\u00a0',' ').replace("…","").replace("...","").trim();
    }
    private static final Pattern REMOVE = Pattern.compile(
        "(?:remove|delete) (?:attached )?(?:attachment|image|photo|file|upload)(?: [0-9]+)?|" +
        "(?:удалить|убрать) (?:прикрепленн(?:ое|ый|ую) )?(?:вложение|изображение|фото|фотографию|файл)(?: [0-9]+)?");
    // Optional resource names. Text and accessibility descriptions take priority.
    static Kind resource(String id) {
        if (id == null || !id.startsWith(ChatMap.CHAT + ":id/")) return Kind.OTHER;
        switch (id.substring(id.indexOf('/')+1)) {
            case "btn_send": case "iv_send": case "send_btn": case "composer_send_button": case "send_message_button": case "send_button": return Kind.SEND;
            case "btn_add": case "btn_attach": case "composer_attach_button": case "add_attachment_button": case "attach_button": return Kind.ADD;
            case "remove_attachment_button": case "remove_image_button": return Kind.REMOVE;
            case "btn_new_chat": case "new_chat_button": return Kind.NEW_CHAT;
            case "read_aloud_button": return Kind.READ;
            case "attach_file_button": case "select_files_button": return Kind.FILES;
            default: return Kind.OTHER;
        }
    }
    static boolean listView(CharSequence description) {
        switch (normalize(description)) {
            case "list view": case "switch to list view": case "show as list":
            case "список": case "в виде списка": case "показать списком":
            case "переключиться на список": return true;
            default: return false;
        }
    }
    static boolean fileDescription(CharSequence description, String filename) {
        if (description == null || !ChatMap.validName(filename)) return false;
        // DocumentsUI may group the exact title and metadata into one spoken label.
        for (String part : description.toString().split("[,\n]"))
            if (filename.equals(part.trim())) return true;
        return false;
    }
    static boolean prompt(String value) {
        String text = normalize(value).replaceAll("\\s+", " ");
        String request = normalize(ChatFlow.PROMPT);
        return text.equals(request) || text.equals("вы: " + request) || text.equals("you: " + request)
            || text.equals("вы сказали: " + request) || text.equals("you said: " + request);
    }
    static boolean thumbnail(String value, String name) {
        String text = normalize(value);
        return (ChatMap.validName(name) && fileDescription(value,name)) ||
            text.matches("(?:attached image|attached photo|image attachment|photo attachment|attachment preview|image preview|прикрепленное изображение|прикрепленное фото|предпросмотр изображения|миниатюра вложения)(?: [0-9]+)?");
    }
    static boolean thinking(String value) {
        String label = normalize(value);
        return label.equals("thinking") || label.equals("размышляю") || label.equals("думаю") ||
            label.equals("идет рассуждение") || label.equals("идет размышление");
    }
    static boolean responseHeader(String value) {
        String label = normalize(value);
        return label.equals("deepseek") || label.equals("deepseek:") || label.equals("deepseek сказал:") ||
            label.equals("deepseek said:") || label.matches("thought for [0-9]+ (seconds?|s)") ||
            label.matches("размышлял [0-9]+ (секунд[уы]?|с)");
    }
    static Kind kind(CharSequence raw) {
        String text = normalize(raw);
        if (REMOVE.matcher(text).matches()) return Kind.REMOVE;
        switch (text) {
            case "scroll to bottom": case "jump to bottom": case "go to bottom": case "scroll down":
            case "scroll to end": case "jump to latest": case "scroll to latest message":
            case "вниз": case "в конец": case "в самый низ": case "к последнему сообщению":
            case "прокрутить вниз": case "прокрутить до конца": case "перейти вниз":
            case "перейти в конец": return Kind.BOTTOM;
            case "remove preview": case "remove image attachment": case "remove file attachment":
            case "удалить прикрепленный файл": case "удалить миниатюру": case "убрать из вложений":
                return Kind.REMOVE;
            case "add": case "добавить": case "attach file": case "прикрепить файл":
            case "upload attachment": case "вложения": case "add file or image":
            case "+": case "плюс": case "plus": case "attach": case "add attachment":
            case "add attachments": case "add photos and files": case "add photos & files":
            case "attach files": case "add files and more": case "add files or photos":
            case "прикрепить": case "добавить вложение": case "добавить фото и файлы":
            case "прикрепить файлы": case "добавить файлы и другое": case "добавить файлы и фото":
            case "добавить фотографии и файлы": return Kind.ADD;
            case "document": case "documents": case "upload document": case "file":
            case "документ": case "документы": case "загрузить документ": case "файл":
            case "файлы": case "выбрать файл": case "выбрать файлы": case "загрузить файл":
            case "загрузить файлы": case "добавить файлы": case "обзор файлов":
            case "files": case "browse files": case "choose files": case "choose file":
            case "upload files": case "upload file": case "add files": return Kind.FILES;
            case "extracting text": case "recognizing text": case "parsing file":
            case "processing file": case "processing image": case "reading file":
            case "распознавание текста": case "извлечение текста": case "чтение файла":
            case "обработка файла": case "обработка изображения": case "анализ файла":
            case "uploading": case "uploading file": case "uploading image": case "загрузка файла":
            case "загрузка изображения": case "идет загрузка": return Kind.UPLOADING;
            case "text extraction failed": case "failed to extract text": case "no text detected":
            case "не удалось извлечь текст": case "текст не найден": case "не удалось распознать текст":
                return Kind.UPLOAD_ERROR;
            case "upload failed": case "file upload failed": case "ошибка загрузки файла":
            case "не удалось загрузить файл": case "не удалось загрузить изображение":
            case "network error": case "waiting for network": case "no internet connection":
            case "нет подключения к интернету": case "ожидание сети": case "ошибка сети":
                return Kind.NETWORK_WAIT;
            case "send to deepseek": case "send question": case "отправить вопрос":
            case "send button": case "send message button": case "submit message":
            case "кнопка отправки": case "отправить в deepseek": case "отправить промпт":
            case "send": case "send message": case "send prompt": case "submit":
            case "отправить": case "отправить сообщение": case "отправить запрос": return Kind.SEND;
            case "read answer aloud": case "read response": case "прочитать ответ":
            case "озвучить сообщение": case "прочитать ответ вслух": case "зачитать вслух":
            case "прослушать ответ": case "read message aloud": case "listen to response":
            case "read aloud": case "read out loud": case "read response aloud":
            case "прочитать вслух": case "читать вслух": case "озвучить":
            case "озвучить ответ": case "прочесть вслух": case "прослушать": return Kind.READ;
            case "stop reading": case "stop reading aloud": case "pause reading":
            case "pause playback": case "остановить чтение": case "остановить чтение вслух": case "остановить озвучивание":
            case "приостановить чтение": case "приостановить воспроизведение": return Kind.STOP_READ;
            case "stop thinking": case "остановить размышление": case "остановить рассуждение":
            case "stop": case "stop generating": case "stop response": case "stop streaming":
            case "остановить": case "остановить генерацию": case "остановить ответ": return Kind.GENERATING;
            case "copy answer": case "копировать содержимое": case "скопировать содержимое":
            case "copy text": case "скопировать текст": case "копировать текст":
            case "copy": case "copy response": case "copy message":
            case "копировать": case "скопировать": case "копировать ответ":
            case "скопировать ответ": case "копировать сообщение": return Kind.COPY;
            case "good answer": case "bad answer": case "нравится": case "не нравится":
            case "good response": case "bad response": case "edit message":
            case "хороший ответ": case "плохой ответ": case "изменить сообщение": return Kind.HISTORY;
            case "new conversation": case "start new chat": case "новый диалог": case "создать чат":
            case "новый чат": case "new chat": case "start a new chat": case "начать новый чат": return Kind.NEW_CHAT;
            default: return Kind.OTHER;
        }
    }
}
