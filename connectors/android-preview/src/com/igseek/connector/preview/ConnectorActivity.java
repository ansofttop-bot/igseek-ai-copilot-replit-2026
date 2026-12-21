package com.igseek.connector.preview;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Locale;

public final class ConnectorActivity extends Activity {
    private static final String CHROME_PACKAGE = "com.android.chrome";
    private static final String ORIGIN_KEY = "preview_origin";
    private final boolean ru = "ru".equals(Locale.getDefault().getLanguage());
    private EditText address;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(16, 16, 20));
        getWindow().setNavigationBarColor(Color.rgb(16, 16, 20));
        SharedPreferences options = getSharedPreferences("connector_preferences", MODE_PRIVATE);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.rgb(16, 16, 20));
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(20), dp(28), dp(20), dp(28));
        scroll.addView(body);

        TextView title = label("IGseek Connector", 29, Color.WHITE);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        add(body, title, 4);
        add(body, label(tr("Тестовая версия • Android", "Preview • Android"), 15, Color.rgb(255, 166, 175)), 20);

        add(body, label(tr("Адрес Preview из вашего проекта IGseek в Vercel. Используйте один и тот же адрес и аккаунт на обоих устройствах.",
            "Use the Preview URL from your IGseek project in Vercel. Use the same URL and account on both devices."),
            16, Color.rgb(225, 225, 232)), 14);

        address = new EditText(this);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        address.setSingleLine(true);
        address.setFilters(new InputFilter[] { new InputFilter.LengthFilter(260) });
        address.setSaveEnabled(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) address.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        address.setHint(tr("HTTPS-адрес предпросмотра", "HTTPS Preview URL"));
        address.setContentDescription(tr("HTTPS-адрес предпросмотра IGseek", "IGseek HTTPS Preview URL"));
        String saved = VerifiedOrigin.normalize(options.getString(ORIGIN_KEY, ""));
        address.setText(saved == null ? "" : saved);
        add(body, address, 12);

        Button open = new Button(this);
        open.setText(tr("Открыть в браузере", "Open in browser"));
        open.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View view) {
            String origin = VerifiedOrigin.normalize(address.getText().toString());
            if (origin == null) {
                address.setError(tr("Введите только HTTPS-адрес вашего проекта IGseek в Vercel, без пути и параметров.",
                    "Enter only your IGseek project's HTTPS address in Vercel, without a path or parameters."));
                return;
            }
            showOpenConfirmation(origin, options);
            }
        });
        add(body, open, 16);
        add(body, label(tr("В браузере: Ассистент → Устройства → Принимать на этом устройстве. Для приёма оставьте панель открытой.",
            "In the browser: Assistant → Devices → Receive on this device. Leave that panel open to receive tasks."),
            15, Color.rgb(225, 225, 232)), 12);
        add(body, label(tr("Основной сайт пока не принимает задания коннектора. Нужен совместимый Preview с настроенной базой и входом. Это приложение не запрашивает пароль или доступ к файлам.",
            "The production site currently does not accept connector tasks. A compatible Preview with sign-in and database configured is required. This app does not ask for a password or access to files."),
            14, Color.rgb(198, 198, 211)), 0);
        setContentView(scroll);
    }

    private void showOpenConfirmation(String origin, SharedPreferences options) {
        AlertDialog.Builder check = new AlertDialog.Builder(this)
            .setTitle(tr("Открыть этот адрес?", "Open this address?"))
            .setMessage(origin + "\n\n" + tr("Продолжайте только если адрес принадлежит вашему проекту IGseek. Вход происходит в браузере.",
                "Continue only if this address belongs to your IGseek project. Sign-in happens in the browser."))
            .setNegativeButton(android.R.string.cancel, null);
        check.setPositiveButton(tr("Открыть", "Open"), new DialogInterface.OnClickListener() {
            @Override public void onClick(DialogInterface dialog, int button) {
            final String receiver = VerifiedOrigin.receiver(origin);
            if (receiver == null) return;
            Intent chrome = browserIntent(receiver).setPackage(CHROME_PACKAGE);
            try {
                startActivity(chrome);
                options.edit().putString(ORIGIN_KEY, origin).apply();
            } catch (ActivityNotFoundException unavailable) {
                try {
                    startActivity(browserIntent(receiver));
                    options.edit().putString(ORIGIN_KEY, origin).apply();
                } catch (ActivityNotFoundException noBrowser) {
                    notice(tr("Установите Chromium-совместимый браузер, например Chrome.",
                        "Install a compatible browser such as Chrome."));
                } catch (SecurityException blocked) {
                    notice(tr("Android не разрешил открыть браузер.", "Android did not allow opening the browser."));
                }
            } catch (SecurityException blocked) {
                notice(tr("Android не разрешил открыть браузер.", "Android did not allow opening the browser."));
            }
            }
        }).show();
    }

    private Intent browserIntent(String receiver) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(receiver)).addCategory(Intent.CATEGORY_BROWSABLE);
    }

    private void notice(String text) {
        new AlertDialog.Builder(this).setMessage(text).setPositiveButton(android.R.string.ok, null).show();
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    private TextView label(String value, int sp, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(sp);
        view.setTextColor(color);
        return view;
    }

    private void add(LinearLayout container, View view, int bottom) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = dp(bottom);
        container.addView(view, params);
    }

    private String tr(String russian, String english) { return ru ? russian : english; }
}
