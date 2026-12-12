---
name: project-map
description: Карта проекта IGseek — структура репозитория, ключевые файлы, API-маршруты, лимиты, окружение и правила работы. Сверяйся с ней при любом сомнении в путях, именах или архитектуре.
source: IGseek internal (составлено по состоянию репозитория main)
license: MIT
---

# IGseek — карта проекта

<!-- DIGEST -->
Репозиторий ansofttop-bot/igseek-ai-copilot-replit-2026 (ветка main): pnpm-монорепо, TypeScript, деплой на Vercel (проект igseekai, корень artifacts/igseek).
- Веб-приложение: artifacts/igseek/src. Роутер TanStack: routes/app.tsx, login.tsx, reset-password.tsx, index.tsx. API-роуты: routes/api/ (chat, flow, library, memory, subscription, sync, transcribe, legal, auth-github, create-donation).
- Серверная логика: artifacts/igseek/src/lib (ai-router, deepseek-models, apimira-image, openrouter-deepseek, openrouter-image, memory-server, library-server, subscription-server, license-keys, web-search, flow-engine, gmail, google-calendar, google-tasks, system-prompts).
- Прод-API на Vercel: api/[...path].mjs → artifacts/igseek/api/index.mjs (диспетчер) → artifacts/api-server/src/imported/_handlers.mjs (бандл ~2,4 МБ: не читай целиком, ищи по имени функции).
- Скиллы: artifacts/igseek/skills/ (registry.json и <id>/SKILL.md), загрузчики artifacts/igseek/api/_skills.mjs и src/lib/skills-service.ts; UI: src/components/workspace/SkillsCatalog.tsx. API GET /api/skills (каталог) и /api/skills?id=... (контекст).
- Лимиты /api/chat (Zod): messages ≤ 50, aiStyle ≤ 2000, libraryFiles ≤ 60, clientMemories ≤ 50. Превышение даёт «Invalid request».
- Не выдумывай пути, функции и переменные. Если не уверен — прямо скажи об этом и предложи проверить файл.
<!-- /DIGEST -->

## 1. Корень репозитория

| Путь | Назначение |
|---|---|
| api/ | Vercel-функции: [...path].mjs (реэкспорт диспетчера) и _skills.mjs (реэкспорт загрузчика скиллов) |
| artifacts/igseek/ | Основное веб-приложение IGseek и серверный диспетчер |
| artifacts/api-server/ | Серверный пакет; внутри src/imported/_handlers.mjs — собранные обработчики |
| artifacts/mockup-sandbox/ | Песочница макетов (назначение не проверено) |
| lib/, scripts/, docs/ | Общие пакеты, скрипты и документация монорепо (содержимое не проверено) |
| replit.md | Шаблон Replit без заполненной информации о проекте — источником правды не считать |
| .agents/, .migration-backup/ | Служебные папки (назначение не проверено) |

Пакетный менеджер — pnpm (npm и yarn запрещены скриптом preinstall). Команды корня: pnpm run typecheck, pnpm run build.

## 2. Веб-приложение (artifacts/igseek/src)

- routes/ — страницы и API-роуты (TanStack Router). routeTree.gen.ts генерируется автоматически, руками не править.
- routes/api/chat.ts — схема тела запроса BodySchema (Zod), описание инструментов модели и потоковая выдача ответа.
- components/ — папки assistant, auth, calendar, flow, fx, gmail, landing, research, subscription, tasks, ui (набор UI-примитивов), visuals и apk.
- lib/ — серверные и клиентские модули (список в разделе 3).
- hooks/, config/, db/, integrations/, types/, assets/ — вспомогательные папки.
- vercel-entry.ts — точка входа для Vercel.
- pages/not-found.tsx — страница 404.

## 3. Модули src/lib (по названиям файлов)

- Модели и маршрутизация: ai-router.ts, deepseek-models.ts, openrouter-deepseek.ts, groq-free.ts, system-prompts.ts.
- Изображения: apimira-image.ts (gpt-image-2 через ApiMira), openrouter-image.ts, photo-limits-server.ts (суточные лимиты фото).
- Память и библиотека: memory-server.ts, library-server.ts, library-pg.ts, unified-library.ts, library-api-client.ts, cloud-sync.ts, sync-server.ts.
- Подписки и ключи: subscription-server.ts, subscription-client.ts, license-keys.ts, auth-server.ts, device-fingerprint.ts, idempotency-server.ts.
- Интеграции Google: gmail.ts, google-calendar.ts, google-tasks.ts, google-workspace-auth.ts, firebase.ts, firebase-service.ts, supabase-rest.ts.
- Автоматизация (вкладка Flow и Engine): flow-engine.ts, flow-terminal.ts, flow-library-store.ts, assistant-server/, assistant-client.ts, assistant-contract.ts.
- Файлы и текст: file-parsers.ts, file-translator.ts, word-parser.ts, mime-utils.ts, web-search.ts.
- Безопасность и ошибки: content-filters.ts, sensitive-topics.ts, error-sanitizer.ts, error-capture.ts, prompt-limits.ts.

## 4. Вкладки продукта

Chat (обычный диалог), Engine (разработка приложений с предпросмотром), Flow (GitHub, терминал, автономные сценарии), Library (файлы, отчёты, артефакты), Assistant (Gmail, Календарь, Google Tasks, уведомления), Memory (долговременная память). Маршруты API: /api/chat, /api/flow, /api/library, /api/memory, /api/assistant, /api/sync, /api/subscription, /api/transcribe, /api/legal.

## 5. Диспетчер artifacts/igseek/api/index.mjs

Обрабатывает до передачи запроса в _handlers.mjs:
- /api/health, /api/skills (список и чтение скиллов), /api/photo-search;
- /api/video/generate, /api/video/status, /api/video/watch (видео через ApiMira) и /api/video/studio (программное видео в браузере);
- /api/subscription (POST): атомарная бронь ключа в Supabase и Firestore до выдачи Pro;
- /api/chat (POST): видео-запросы, быстрый прямой маршрут к ApiMira для обычных сообщений, вставка реальных фото по тегу [[PHOTO: запрос]], подмешивание скиллов.

Быстрый маршрут не используется при наличии вложений, веб-поиска, режима изображений, файлов библиотеки и при запросах про почту, календарь, память, файлы и GitHub — они идут в полный обработчик.

## 6. Окружение (только имена переменных)

APIMIRA_API_KEY, APIMIRA_BASE_URL, OPENROUTER_API_KEY, DEEPSEEK_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY (и SUPABASE_SERVICE_ROLE_KEY при наличии), FIREBASE_PROJECT_ID, FIREBASE_DATABASE_ID, DATABASE_URL. Значения никогда не показывай и не записывай в ответы, файлы или логи.

## 7. Модели и режимы

Режимы чата: instinct, chat, f1. Агенты: universal, coder, hacker, mentor, psy, creative. Рабочие пространства: chat, engine. Быстрый маршрут использует deepseek/deepseek-v4-flash с запасной deepseek/deepseek-v3.2. Видео: alibaba/wan-2.6, google/veo-3.1-fast, bytedance/seedance-2.0-fast.

Инструменты полного маршрута (chat.ts): create_artifact, generate_image, edit_image, web_search, find_web_image, manage_calendar_event, manage_google_task, manage_gmail, send_push_notification, search_and_read_library, translate_file_with_deepseek, search_and_read_memory, manage_memory, refuse_unsupported_request, suggest_tab_transition.

## 8. Правила работы с проектом

1. Перед правкой найди реальный файл и прочитай нужный фрагмент. Не угадывай имена функций и пути.
2. _handlers.mjs очень большой: ищи по имени функции или строке, не загружай целиком.
3. Не нарушай лимиты Zod из раздела 2 и схему /api/chat — иначе пользователи получат «Invalid request».
4. Платные действия (видео и изображения через ApiMira, отправка писем, удаление данных) — только по явной просьбе пользователя и с проверкой входа в аккаунт.
5. Не заявляй «исправлено» или «работает», пока результат не проверен; чётко отделяй проверенное от предположений.
6. Если вопрос касается файлов или структуры, а ответа здесь нет, скажи: «в карте проекта этого нет, нужно проверить код» — и не додумывай.

## 9. Что не подтверждено

- Как именно собирается _handlers.mjs: возможно, из src/routes/api и src/lib. Из-за этого правка исходников может не попасть в прод без пересборки бандла — проверь перед работой.
- Назначение lib/, scripts/, docs/, mockup-sandbox/, .agents/ и .migration-backup/.
- Счётчик 30-секундной паузы видео хранится в памяти экземпляра функции и не общий между экземплярами.

## UX evolution (предложенная ветка, до merge)
- `src/styles/tokens-polish.css` — единый завершающий слой токенов, доступности и scoped UX-стилей.
- `src/components/workspace/` — быстрые действия, каталог skills, карточки изображений, состояния и маркер запрошенного навыка.
- `src/lib/api-response.ts` — общий слой JSON/HTTP ошибок, без автоматического повтора изменяющих запросов.
- `src/hooks/useKeyboardViewport.ts` — корректировка высоты APK при экранной клавиатуре.
- `tests/ux-regression.test.ts` — локальные тесты нормализации API и маркеров навыков.
