package org.mandarin.remote;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.concurrent.TimeUnit;
import okhttp3.*;

final class RemoteSession {
    interface Screen {
        void status(String message, String digits, boolean canJoin);
        void render(JSONObject view) throws JSONException;
    }

    private static final String ORIGIN = "https://" + BuildConfig.SHOW_HOST;
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .followRedirects(false).pingInterval(20, TimeUnit.SECONDS).build();
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final SharedPreferences store;
    private final Screen screen;
    private WebSocket socket;
    private int retry = 500;
    private int revision = -1;

    RemoteSession(Context context, Screen screen) {
        this.screen = screen;
        store = context.getSharedPreferences("remote", Context.MODE_PRIVATE);
    }

    void start(String invite) {
        String key = store.getString("key", null);
        if (key != null) connect("resume", key);
        else if (invite != null) join(invite);
        else screen.status("Нажмите «Пульт» на общем экране и наведите камеру на QR-код.", "", true);
    }

    void join(String pin) {
        connect("scan", pin);
    }

    private void connect(String action, String key) {
        stop();
        screen.status("Соединяемся с экраном…", "", false);
        Request request = new Request.Builder().url(ORIGIN + "/ws").header("Origin", ORIGIN).build();
        socket = CLIENT.newWebSocket(request, new WebSocketListener() {
            @Override public void onOpen(WebSocket ws, Response response) {
                try {
                    ws.send(new JSONObject().put("type", "remote." + action).put("key", key).toString());
                } catch (JSONException e) { ws.cancel(); }
            }

            @Override public void onMessage(WebSocket ws, String text) {
                ui.post(() -> {
                    if (socket != ws) return;
                    try { receive(new JSONObject(text)); }
                    catch (JSONException ex) { reset("Не удалось прочитать ответ экрана. Подключитесь заново."); }
                });
            }

            @Override public void onClosing(WebSocket ws, int code, String reason) {
                ws.close(1000, null);
                ui.post(() -> lost(ws, code));
            }

            @Override public void onFailure(WebSocket ws, Throwable error, Response response) {
                ui.post(() -> lost(ws, 0));
            }
        });
    }

    private void receive(JSONObject message) throws JSONException {
        switch (message.getString("type")) {
            case "confirm":
                screen.status("Сверьте цифры и нажмите «Подключить» на общем экране.", message.getString("code"), false);
                break;
            case "ready":
                retry = 500;
                store.edit().putString("key", message.getString("key")).apply();
                screen.status("Ждём общий экран…", "", false);
                break;
            case "offline":
                revision = -1;
                screen.status("Общий экран отключён. Ждём возвращения…", "", false);
                break;
            case "state":
                JSONObject view = message.getJSONObject("view");
                revision = view.getInt("revision");
                screen.render(view);
                break;
            case "ended":
                reset("Сеанс завершён. Откройте на экране новый код пульта.");
                break;
        }
    }

    private void lost(WebSocket ws, int code) {
        if (ws != socket) return;
        socket = null;
        revision = -1;
        if (code == 1008) {
            reset("Код недействителен. Откройте «Пульт» на экране заново.");
        } else if (store.contains("key")) {
            screen.status("Восстанавливаем соединение…", "", false);
            ui.postDelayed(() -> start(null), retry);
            retry = Math.min(5000, retry * 2);
        } else reset("Нет связи с экраном. Проверьте интернет и код.");
    }

    void press(String id, Integer value) {
        if (socket == null || revision < 0) return;
        try {
            socket.send(new JSONObject().put("type", "remote.press").put("id", id)
                    .put("revision", revision).put("value", value).toString());
        } catch (JSONException ex) { throw new IllegalStateException(ex); }
    }

    void leave() {
        if (socket != null) socket.send("{\"type\":\"remote.end\"}");
        reset("Для подключения откройте «Пульт» на общем экране.");
    }

    private void reset(String help) {
        stop();
        store.edit().remove("key").apply();
        screen.status(help, "", true);
    }

    void stop() {
        ui.removeCallbacksAndMessages(null);
        revision = -1;
        if (socket != null) socket.close(1000, null);
        socket = null;
    }
}
