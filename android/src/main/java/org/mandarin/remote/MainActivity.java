package org.mandarin.remote;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.Manifest;
import android.content.pm.PackageManager;
import com.google.zxing.BarcodeFormat;
import com.journeyapps.barcodescanner.CameraPreview;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;
import java.util.Collections;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import org.json.*;

public final class MainActivity extends Activity implements RemoteSession.Screen {
    private static final int PAPER=0xfffff3d9, GOLD=0xffffcb60, MINT=0xff87efc3, TEAL=0xff11645b,
            MUTED=0xffc2ddda, DARK=0xff082c31, CARD=0xff103f44;
    private static final int FULL=-1, WRAP=-2;
    private RemoteSession session;
    private LinearLayout content, footer;
    private ScrollView scroll;
    private TextView badge;
    private String previousSlide;
    private Dialog scanner;
    private static final int SCAN = 42;

    @Override public void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        session = new RemoteSession(this, this);
        LinearLayout root = column();
        root.setBackgroundColor(DARK);
        root.setPadding(dp(16),dp(12),dp(16),dp(12));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft()+dp(16), insets.getSystemWindowInsetTop()+dp(12),
                    insets.getSystemWindowInsetRight()+dp(16), insets.getSystemWindowInsetBottom()+dp(12));
            return insets;
        });
        LinearLayout header = row(root);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.mandarin);
        header.addView(logo,dp(36),dp(36));
        TextView title = label(header,"Пульт",23,PAPER,true);
        title.setPadding(dp(10),0,0,0);
        title.setLayoutParams(new LinearLayout.LayoutParams(0,WRAP,1));
        badge = label(header,"",13,GOLD,true);
        badge.setPadding(dp(10),dp(6),dp(10),dp(6));
        badge.setBackground(shape(CARD,16));
        scroll = new ScrollView(this);
        content = column();
        content.setPadding(0,dp(6),0,dp(16));
        scroll.addView(content,FULL,WRAP);
        root.addView(scroll,new LinearLayout.LayoutParams(FULL,0,1));
        footer = row(root);
        setContentView(root);
        root.requestApplyInsets();
    }

    @Override protected void onStart() {
        super.onStart();
        Uri link = getIntent().getData();
        getIntent().setData(null);
        session.start(invitation(link == null ? "" : link.toString()));
    }

    static String invitation(String text) {
        String prefix = "https://" + BuildConfig.SHOW_HOST + "/remote.html#";
        if (text == null || !text.startsWith(prefix) || text.length() != prefix.length()+36) return null;
        String key = text.substring(prefix.length());
        return key.matches("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}") ? key : null;
    }

    private void scan() {
        if (scanner != null) return;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, SCAN);
            return;
        }
        Dialog dialog = new Dialog(this, android.R.style.Theme_Material_NoActionBar_Fullscreen);
        scanner = dialog;
        LinearLayout box = column();
        box.setBackgroundColor(DARK);
        box.setPadding(dp(16),dp(44),dp(16),dp(48));
        label(box,"Сканирование QR-кода",24,PAPER,true);
        TextView hint = label(box,"Наведите камеру на код пульта на общем экране.",16,MUTED,false);
        DecoratedBarcodeView camera = new DecoratedBarcodeView(this);
        camera.setDecoderFactory(new DefaultDecoderFactory(Collections.singleton(BarcodeFormat.QR_CODE)));
        camera.getStatusView().setVisibility(View.GONE);
        camera.getViewFinder().setLaserVisibility(true);
        box.addView(camera,new LinearLayout.LayoutParams(FULL,0,1));
        button(box,"Ввести код вручную",TEAL,dialog::dismiss);
        dialog.setContentView(box);
        dialog.setOnDismissListener(d -> {
            camera.getBarcodeView().stopDecoding();
            camera.pause();
            if (scanner == dialog) scanner = null;
        });
        camera.getBarcodeView().addStateListener(new CameraPreview.StateListener() {
            public void previewSized() {}
            public void previewStarted() {}
            public void previewStopped() {}
            public void cameraClosed() {}
            public void cameraError(Exception e) {
                if (!dialog.isShowing()) return;
                dialog.dismiss();
                Toast.makeText(MainActivity.this,"Камера недоступна. Введите восемь цифр.",Toast.LENGTH_LONG).show();
            }
        });
        dialog.show();
        camera.decodeContinuous(result -> {
            if (!dialog.isShowing()) return;
            String key = invitation(result.getText());
            if (key == null) {
                hint.setText("Это другой QR-код. Откройте «Пульт» на общем экране.");
                hint.setTextColor(GOLD);
                return;
            }
            camera.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            dialog.dismiss();
            session.join(key);
        });
        camera.resume();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (code != SCAN) return;
        if (results.length>0 && results[0] == PackageManager.PERMISSION_GRANTED) scan();
        else Toast.makeText(this,"Нет доступа к камере. Введите восемь цифр.",Toast.LENGTH_LONG).show();
    }

    @Override protected void onPause() {
        if (scanner != null) scanner.dismiss();
        super.onPause();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        recreate();
    }

    @Override protected void onStop() {
        session.stop();
        super.onStop();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
    private GradientDrawable shape(int color, int radius) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(radius));
        return bg;
    }
    private LinearLayout column() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        return box;
    }
    private LinearLayout row(LinearLayout parent) {
        LinearLayout box = new LinearLayout(this);
        box.setGravity(Gravity.CENTER_VERTICAL);
        parent.addView(box,FULL,WRAP);
        return box;
    }
    private LinearLayout card() {
        LinearLayout box = column();
        box.setBackground(shape(CARD,22));
        box.setPadding(dp(18),dp(18),dp(18),dp(18));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(FULL,WRAP);
        p.topMargin = dp(12);
        content.addView(box,p);
        return box;
    }
    private TextView label(LinearLayout parent, String value, int size, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setPadding(0,dp(3),0,dp(5));
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        parent.addView(t,WRAP,WRAP);
        return t;
    }
    private Button button(LinearLayout parent, String text, int color, Runnable action) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(text);
        b.setTextSize(16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setMinHeight(dp(52));
        b.setMinWidth(0);
        b.setPadding(dp(9),dp(10),dp(9),dp(10));
        b.setTextColor(color == GOLD ? 0xff322111 : PAPER);
        b.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x33ffffff),shape(color,15),null));
        b.setOnClickListener(v -> action.run());
        boolean horizontal = parent.getOrientation() == LinearLayout.HORIZONTAL;
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(horizontal ? 0 : FULL,WRAP,horizontal ? 1 : 0);
        p.topMargin = dp(9);
        if (horizontal && parent.getChildCount()>0) p.leftMargin=dp(8);
        parent.addView(b,p);
        return b;
    }
    private void control(LinearLayout parent, String id, String label, int color) {
        button(parent,label,color,() -> session.press(id,null));
    }
    private void clearScreen() {
        content.removeAllViews();
        footer.removeAllViews();
    }

    @Override public void status(String message, boolean canJoin) {
        clearScreen();
        previousSlide = null;
        badge.setTextColor(GOLD);
        badge.setText(canJoin ? "Семейное шоу" : "Подключение");
        LinearLayout panel = card();
        label(panel,canJoin ? "Подключить пульт" : "Связь с экраном",23,PAPER,true);
        TextView help = label(panel,message,16,MUTED,false);
        help.setLineSpacing(dp(2),1);
        help.setPadding(0,dp(4),0,dp(16));
        if (canJoin) {
            LinearLayout scan = row(panel);
            scan.setGravity(Gravity.CENTER);
            scan.setPadding(dp(12),dp(14),dp(12),dp(14));
            scan.setMinimumHeight(dp(56));
            scan.setBackground(new android.graphics.drawable.RippleDrawable(
                    android.content.res.ColorStateList.valueOf(0x33ffffff),shape(GOLD,15),null));
            TextView caption = label(scan,"Сканировать QR-код",16,0xff322111,true);
            caption.setPadding(0,0,0,0);
            caption.setGravity(Gravity.CENTER);
            caption.setCompoundDrawablesWithIntrinsicBounds(R.drawable.scan,0,0,0);
            caption.setCompoundDrawablePadding(dp(10));
            scan.setFocusable(true);
            scan.setOnClickListener(v -> scan());
            TextView alternative = label(panel,"Или введите код с экрана",15,MUTED,false);
            alternative.setLayoutParams(new LinearLayout.LayoutParams(FULL,WRAP));
            alternative.setGravity(Gravity.CENTER);
            alternative.setPadding(0,dp(20),0,dp(12));
            EditText pin = new EditText(this);
            pin.setInputType(InputType.TYPE_CLASS_NUMBER);
            pin.setFilters(new InputFilter[]{new InputFilter.LengthFilter(8)});
            pin.setHint("········");
            pin.setContentDescription("Восемь цифр под QR-кодом");
            pin.setHintTextColor(0xff8cb3b1);
            pin.setTextColor(PAPER);
            pin.setTextSize(24);
            pin.setTypeface(Typeface.MONOSPACE);
            pin.setPadding(dp(4),0,dp(4),0);
            pin.setLetterSpacing(0.13f);
            pin.setGravity(Gravity.CENTER);
            pin.setBackground(shape(DARK,15));
            pin.setSingleLine();
            pin.setImeOptions(EditorInfo.IME_ACTION_DONE);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(FULL,dp(60));
            panel.addView(pin,params);
            Button pair = button(panel,"Подключиться",TEAL,() -> {
                String code = pin.getText().toString();
                if (!code.matches("[0-9]{8}")) { pin.setError("Введите 8 цифр"); return; }
                getSystemService(InputMethodManager.class).hideSoftInputFromWindow(pin.getWindowToken(),0);
                session.join(code);
            });
            pin.setOnEditorActionListener((v,id,e) -> { pair.performClick(); return true; });
            TextView note = label(panel,"8 цифр под QR-кодом пульта",14,MUTED,false);
            note.setLayoutParams(new LinearLayout.LayoutParams(FULL,WRAP));
            note.setGravity(Gravity.CENTER);
            note.setPadding(0,dp(14),0,0);
        } else {
            button(panel,"Отменить",TEAL,session::leave);
        }
    }

    private void volume(LinearLayout parent, JSONObject audio, String id, String title) {
        LinearLayout line = row(parent);
        TextView name = label(line,title,15,PAPER,false);
        name.setWidth(dp(113));
        SeekBar bar = new SeekBar(this);
        bar.setContentDescription(title);
        bar.setMax(100);
        bar.setProgress(audio.optInt(id));
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onStartTrackingTouch(SeekBar s) {}
            public void onProgressChanged(SeekBar s,int progress,boolean user) {}
            public void onStopTrackingTouch(SeekBar s) { session.press(id,s.getProgress()); }
        });
        line.addView(bar,new LinearLayout.LayoutParams(0,dp(50),1));
    }

    @Override public void render(JSONObject view) throws JSONException {
        int position = scroll.getScrollY();
        clearScreen();
        badge.setText("●  На связи");
        badge.setTextColor(MINT);
        LinearLayout panel = card();
        String title = view.optString("title");
        String subtitle = view.optString("subtitle");
        String slide = subtitle + title;
        if (!subtitle.isEmpty()) label(panel,subtitle,14,GOLD,true);
        label(panel,title,title.length()>55 ? 20 : 25,PAPER,true);
        if (view.has("body")) label(panel,view.getString("body"),16,MUTED,false);
        if (view.has("answer")) label(panel,"Только вам · "+view.getString("answer"),17,GOLD,true);
        JSONArray actions = view.getJSONArray("actions");
        boolean home = false;
        LinearLayout cells = null;
        for (int i=0;i<actions.length();i++) {
            JSONObject item = actions.getJSONObject(i);
            String id = item.getString("id"), kind = item.getString("kind");
            if (id.equals("menu")) { home = true; continue; }
            boolean cell = kind.equals("cell") || id.equals("fullscreen") || id.equals("windowed") || id.endsWith("-portrait");
            if (!cell) cells = null;
            if (cell && (cells == null || cells.getChildCount()==2)) cells = row(panel);
            int color = kind.equals("main") ? GOLD : kind.equals("quiet") ? DARK :
                    id.equals("mandarin") ? 0xffa14315 : TEAL;
            control(cell ? cells : panel,id,item.getString("label"),color);
        }
        JSONObject audio = view.optJSONObject("audio");
        if (audio != null) {
            LinearLayout sound = card();
            label(sound,"Звук на экране",19,PAPER,true);
            String track = audio.optString("track");
            if (!track.isEmpty()) {
                label(sound,track,15,MUTED,false);
                LinearLayout transport = row(sound);
                control(transport,"prev-track","Назад",TEAL);
                control(transport,"toggle-music",audio.optBoolean("paused") ? "Играть" : "Пауза",TEAL);
                control(transport,"next-track","Вперёд",TEAL);
            } else label(sound,"Добавьте плейлист на ноутбуке.",15,MUTED,false);
            volume(sound,audio,"background","Музыка");
            volume(sound,audio,"effects","Ролики и песни");
        }
        {
            LinearLayout sound = card();
            boolean editing = view.optBoolean("editor");
            control(sound,"editor",editing ? "Вернуть режим зрителя" : "Режим редактора",editing ? GOLD : TEAL);
            if (editing) label(sound,"На экране доступны кнопка ведущего и замена роликов в «Битве поколений».",14,MUTED,false);
        }
        button(content,"Отключить пульт",DARK,() -> new AlertDialog.Builder(this)
                .setMessage("Отключить пульт от экрана?").setNegativeButton("Отмена",null)
                .setPositiveButton("Отключить",(d,w) -> session.leave()).show());
        control(footer,"voice",view.optBoolean("speaking") ? "Остановить" : "▶  Ведущий",GOLD);
        if (home) control(footer,"menu","К конкурсам",TEAL);
        boolean same = slide.equals(previousSlide);
        previousSlide = slide;
        scroll.post(() -> scroll.scrollTo(0,same ? position : 0));
    }
}
