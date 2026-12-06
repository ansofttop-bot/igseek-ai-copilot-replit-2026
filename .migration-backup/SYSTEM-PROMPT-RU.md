# Единый системный промпт IGseek

Файл для редактирования: `src/config/global-system-prompt.ts`.
В Replit он находится в `artifacts/igseek/src/config/global-system-prompt.ts`.

1. Замените текст внутри обратных кавычек у `GLOBAL_CUSTOM_SYSTEM_PROMPT`.
2. Оставьте `GLOBAL_PROMPT_MODE = "replace_base"` и все значения
   `GLOBAL_PROMPT_APPLY_TO` равными `true`.
3. Сохраните файл и пересоберите / опубликуйте приложение.

Общий текст передаётся модели как system-промпт в Chat, Engine и Flow.
Специализация выбранного агента добавляется отдельно после общего текста:
Universal, Coder, Hacker, Mentor, Psy и Creative сохраняют свои роли.
Для изменения общего промпта не редактируйте `AGENT_ADDENDA`.

Это TypeScript-строка: обратную кавычку внутри текста экранируйте как \`,
а последовательность `${` — как `\${`.
Пустой промпт включает стандартный базовый промпт приложения.

После правок серверного промпта в Replit выполните
`bash deploy/export-igseek-vercel.sh` и перезапустите API-сервер.
Для скачанного репозитория GitHub/Vercel достаточно новой сборки/деплоя.
