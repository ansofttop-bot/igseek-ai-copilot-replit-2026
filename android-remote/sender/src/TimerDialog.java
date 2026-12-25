package io.igseek.remote;

import android.app.AlertDialog;
import android.view.Gravity;
import android.widget.*;
import java.util.Locale;
import java.util.function.IntConsumer;

final class TimerDialog {
    private static NumberPicker wheel(Panel host, LinearLayout row, String title, int value) {
        LinearLayout group = new LinearLayout(host);
        group.setOrientation(LinearLayout.VERTICAL);
        group.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView label = new TextView(host);
        label.setText(title);
        label.setTextColor(Panel.SUB);
        group.addView(label);
        NumberPicker picker = new NumberPicker(host);
        picker.setMinValue(0);
        picker.setMaxValue(59);
        picker.setFormatter(n -> String.format(Locale.ROOT,"%02d",n));
        picker.setValue(value);
        picker.setContentDescription(title);
        group.addView(picker,new LinearLayout.LayoutParams(host.dp(96),host.dp(140)));
        row.addView(group,new LinearLayout.LayoutParams(0,-2,1));
        return picker;
    }

    static AlertDialog show(Panel host, int op, IntConsumer onStart) {
        String key = "delay_" + op;
        int previous = host.prefs().getInt(key, 5);
        LinearLayout box = new LinearLayout(host);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(host.dp(16),host.dp(16),host.dp(16),host.dp(4));
        LinearLayout row = new LinearLayout(host);
        box.addView(row);
        NumberPicker minutes = wheel(host,row,"Минуты",previous/60);
        NumberPicker seconds = wheel(host,row,"Секунды",previous%60);
        LinearLayout presets = new LinearLayout(host);
        box.addView(presets);
        for (int n : new int[]{5,10,30,60}) {
            Button quick = new Button(host);
            quick.setAllCaps(false);
            quick.setText(n == 60 ? "1 мин" : n + " с");
            quick.setTextSize(13);
            quick.setPadding(0,0,0,0);
            quick.setOnClickListener(v -> {
                minutes.clearFocus(); seconds.clearFocus();
                minutes.setValue(n/60); seconds.setValue(n%60);
            });
            presets.addView(quick,new LinearLayout.LayoutParams(0,host.dp(48),1));
        }
        TextView help = new TextView(host);
        help.setText("Оставьте пульт открытым. При сворачивании таймер отменится.");
        help.setTextColor(Panel.SUB);
        help.setPadding(0,host.dp(10),0,0);
        box.addView(help);
        ScrollView scroll = new ScrollView(host);
        scroll.addView(box);
        AlertDialog dialog = new AlertDialog.Builder(host)
            .setTitle(op == Wire.CAPTURE ? "Таймер фото" : "Таймер запроса «реши»")
            .setView(scroll).setNegativeButton("Отмена",null)
            .setPositiveButton("Запустить",null).show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            minutes.clearFocus(); seconds.clearFocus();
            int total = minutes.getValue()*60+seconds.getValue();
            if (total == 0) {
                help.setText("Выберите хотя бы 1 секунду.");
                help.setTextColor(Panel.ALERT);
                return;
            }
            host.prefs().edit().putInt(key,total).apply();
            dialog.dismiss();
            onStart.accept(total);
        });
        return dialog;
    }
}
