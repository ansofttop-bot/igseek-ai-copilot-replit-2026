# APK = базовый WebView + автоопределение среды

Один и тот же веб-билд открывается в двух местах: в обычном браузере и внутри APK.
Интерфейс выбирается автоматически, пользователь не видит момента переключения.

## Как определяется среда

| Сигнал | Где | Значение |
| --- | --- | --- |
| `IGseekAndroidApp` в `User-Agent` | `android-wrapper` добавляет маркер к UA | APK |
| `IGseekNativeBridge.getRuntime() === "apk"` | JS-мост WebView | APK |
| `document.referrer` начинается с `android-app://` | переход из нативного экрана | APK |
| `window.Capacitor.isNativePlatform()` | Capacitor-сборка | APK |
| всё остальное | браузер / PWA | браузер |

Ручная проверка на десктопе: откройте сайт с `?runtime=apk` (включает APK-оболочку)
или `?runtime=browser` (принудительно обычный веб-интерфейс). Выбор запоминается на
сессию в `sessionStorage`.

Код: [`src/lib/app-runtime.ts`](../src/lib/app-runtime.ts), ранняя разметка `<html data-runtime>`
выполняется inline-скриптом в [`index.html`](../index.html) до первой отрисовки.

## Что меняется в APK-режиме

* `<html class="apk-shell" data-runtime="apk">` — все правила в `src/apk-shell.css`
  скоупятся только под этот класс, поэтому браузерная версия не меняется вообще.
* Появляется нижний док как в нативном приложении: Чат / Flow / Библиотека / Engine / Ещё
  (`src/components/apk/ApkDock.tsx`). «Ещё» открывает тот же drawer, что и раньше.
* Учитываются `safe-area-inset-*`, отключены «резинка», pull-to-refresh и системные скроллбары.
* Скрываются браузерные элементы (установка PWA и т.п.).

## Как сделан незаметный переход

1. `android-wrapper` рисует поверх WebView нативный splash в цветах приложения
   (светлая/тёмная тема берётся из `igseek:theme`).
2. WebView стартует с тем же цветом фона, поэтому белой вспышки нет.
3. Веб-билд после первого кадра вызывает `IGseekNativeBridge.pageReady()`.
4. Splash плавно растворяется уже поверх готового интерфейса. Если мост недоступен,
   срабатывает резервный таймер по `onPageFinished`.

## Сборка APK

```
cd android-wrapper
./gradlew assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```

CI: `.github/workflows/build-webview-apk.yml` собирает APK при изменениях в `android-wrapper/`
и складывает артефакт в `android-wrapper/builds/IGseek-webview-debug.apk`.

Адрес сайта задаётся в `android-wrapper/app/src/main/res/values/strings.xml`
(`app_web_url`); для QA его можно переопределить intent-extra `igseek.target_url`.

Нативное приложение (`android-app/`) не тронуто и продолжает собираться своим workflow.
