package io.igseek.remote;

import android.Manifest;
import android.app.*;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.util.*;

abstract class Panel extends Activity {
    static final int BG = 0xff0c1219, SURFACE = 0xff17212d, LIGHT = 0xfff0f5ff,
        SUB = 0xffaebecd, MINT = 0xff82edc9, BLUE = 0xff9ec8ff, ALERT = 0xffffb59a;
    final Handler ui = new Handler(Looper.getMainLooper());
    BluetoothAdapter adapter;
    BluetoothDevice peer;
    LinearLayout page;
    TextView status;
    Button choose;
    boolean visible, requesting;
    int accent;

    int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    GradientDrawable bg(int color, int radius) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(dp(radius)); d.setColor(color);
        return d;
    }
    void add(View v, int height, int margin) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, height < 0 ? height : dp(height));
        lp.topMargin = dp(margin); page.addView(v, lp);
    }
    TextView label(String name, int size, int color, int margin) {
        TextView t = new TextView(this);
        t.setText(name); t.setTextColor(color); t.setTextSize(size);
        t.setLineSpacing(dp(2), 1f);
        add(t, -2, margin); return t;
    }
    Button button(String name, int fill, int color, int height, int top, Runnable action) {
        Button b = new Button(this);
        b.setAllCaps(false); b.setText(name); b.setTextSize(height >= 80 ? 21 : 16);
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        b.setTextColor(color); b.setBackground(new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x447f97ab), bg(fill, 18), null));
        b.setPadding(dp(16),dp(10),dp(16),dp(10)); b.setMinimumHeight(dp(height));
        b.setOnClickListener(v -> action.run()); add(b, -2, top);
        return b;
    }
    void enable(Button b, boolean yes) { b.setEnabled(yes); b.setAlpha(yes ? 1f : .45f); }
    void note(String text, int color) { status.setText(text); status.setTextColor(color); }
    void panel(String title, String role, int color) {
        accent = color;
        getWindow().setStatusBarColor(BG); getWindow().setNavigationBarColor(BG);
        getWindow().getDecorView().setBackgroundColor(BG);
        ScrollView root = new ScrollView(this);
        root.setFillViewport(true); root.setBackgroundColor(BG);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, w) -> {
                Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return w;
            });
        }
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL); page.setPadding(dp(22),dp(22),dp(22),dp(28));
        root.addView(page, new ScrollView.LayoutParams(-1, -2)); setContentView(root);
        label("BLUETOOTH   /   " + role, 12, color, 0).setLetterSpacing(.12f);
        label(title, 36, LIGHT, 6).setTypeface(Typeface.DEFAULT_BOLD);
        choose = button("Выбрать телефон  ⌄", SURFACE, LIGHT, 54, 18, this::pick);
        status = label("", 16, SUB, 14); status.setMinLines(2);
        adapter = getSystemService(BluetoothManager.class).getAdapter();
    }
    String[] permissions() {
        return Build.VERSION.SDK_INT >= 31 ? new String[]{Manifest.permission.BLUETOOTH_CONNECT} : new String[0];
    }
    boolean granted() {
        for (String p : permissions())
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }
    abstract void refresh();
    abstract void changedPeer();
    boolean bluetoothReady() { return adapter != null && granted() && adapter.isEnabled(); }
    SharedPreferences prefs() { return getSharedPreferences("bluetooth", MODE_PRIVATE); }
    void reload() {
        peer = null;
        if (adapter == null) {
            note("На этом телефоне нет Bluetooth.", ALERT);
        } else if (!granted()) {
            choose.setText("Разрешить доступ");
            note("Для настройки нажмите «Разрешить доступ».", SUB);
        } else if (!adapter.isEnabled()) {
            choose.setText("Включить Bluetooth"); note("Bluetooth выключен.", ALERT);
        } else {
            String address = prefs().getString("peer", "");
            for (BluetoothDevice d : adapter.getBondedDevices())
                if (d.getAddress().equals(address)) peer = d;
            choose.setText(peer == null ? "Выбрать телефон  ⌄" : deviceName(peer) + "   ⌄");
            if (peer == null) note("Сначала свяжите телефоны в настройках Bluetooth, затем выберите пару.", SUB);
        }
        refresh();
    }
    private String deviceName(BluetoothDevice d) {
        String name = d.getName();
        return name == null ? d.getAddress() : name;
    }
    void pick() {
        if (adapter == null) return;
        if (!granted()) {
            if (!requesting) { requesting = true; requestPermissions(permissions(), 1); }
            return;
        }
        if (!adapter.isEnabled()) { bluetoothSettings(); return; }
        ArrayList<BluetoothDevice> list = new ArrayList<>(adapter.getBondedDevices());
        String[] names = new String[list.size()];
        for (int i = 0; i < list.size(); i++)
            names[i] = deviceName(list.get(i)) + "\n" + list.get(i).getAddress();
        AlertDialog.Builder dialog = new AlertDialog.Builder(this).setTitle("Сопряжённые устройства");
        if (list.isEmpty()) dialog.setMessage("Выполните сопряжение в настройках Bluetooth.");
        else dialog.setItems(names, (d, i) -> {
            changedPeer();
            prefs().edit().putString("peer", list.get(i).getAddress()).apply();
            reload();
        });
        dialog.setNeutralButton("Настройки Bluetooth", (d, i) -> bluetoothSettings())
            .setNegativeButton("Отмена", null).show();
    }
    private void bluetoothSettings() { startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS)); }
    @Override public void onRequestPermissionsResult(int code,String[] p,int[] results) {
        super.onRequestPermissionsResult(code,p,results);
        requesting = false;
        if (granted()) reload();
        else new AlertDialog.Builder(this).setTitle("Нужны разрешения")
            .setMessage("Откройте настройки приложения и проверьте разрешения.")
            .setPositiveButton("Открыть", (d,i) -> startActivity(new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + getPackageName()))))
            .setNegativeButton("Отмена", null).show();
    }
    @Override protected void onResume() { super.onResume(); visible = true; reload(); }
    @Override protected void onPause() { visible = false; super.onPause(); }
    @Override protected void onDestroy() { ui.removeCallbacksAndMessages(null); super.onDestroy(); }
}
