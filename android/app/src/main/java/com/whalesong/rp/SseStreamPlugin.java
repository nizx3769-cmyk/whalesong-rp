package com.whalesong.rp;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 零第三方依赖的原生 SSE 流式请求插件。
 * 用于在安卓 WebView 内绕开 CORS，并以逐块 UTF-8 的方式实时回传 DeepSeek / OpenAI 兼容接口的流式响应。
 */
@CapacitorPlugin(name = "SseStream")
public class SseStreamPlugin extends Plugin {

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Map<String, ActiveRequest> activeRequests = new ConcurrentHashMap<>();

    private static class ActiveRequest {
        final AtomicBoolean aborted = new AtomicBoolean(false);
        volatile HttpURLConnection connection;
    }

    @PluginMethod
    public void startStream(PluginCall call) {
        final String id = call.getString("id");
        final String urlStr = call.getString("url");
        final JSObject headersObj = call.getObject("headers", new JSObject());
        final String body = call.getString("body", "");

        if (id == null || id.isEmpty() || urlStr == null || urlStr.isEmpty()) {
            call.reject("缺少必需参数 id 或 url");
            return;
        }
        if (!urlStr.startsWith("https://")) {
            call.reject("仅允许 HTTPS 接口地址");
            return;
        }

        final ActiveRequest req = new ActiveRequest();
        activeRequests.put(id, req);

        JSObject ack = new JSObject();
        ack.put("id", id);
        call.resolve(ack);

        executor.execute(() -> runStream(id, urlStr, headersObj, body, req));
    }

    @PluginMethod
    public void getJson(PluginCall call) {
        final String urlStr = call.getString("url");
        final JSObject headersObj = call.getObject("headers", new JSObject());

        if (urlStr == null || urlStr.isEmpty()) {
            call.reject("缺少必需参数 url");
            return;
        }
        if (!urlStr.startsWith("https://")) {
            call.reject("仅允许 HTTPS 接口地址");
            return;
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setDoInput(true);
                conn.setUseCaches(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);

                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        String val = headersObj.getString(key);
                        if (val != null) {
                            conn.setRequestProperty(key, val);
                        }
                    }
                }

                int status = conn.getResponseCode();
                boolean ok = status >= 200 && status < 300;
                String contentType = conn.getContentType();

                StringBuilder sb = new StringBuilder();
                InputStream stream = ok ? conn.getInputStream() : conn.getErrorStream();
                if (stream != null) {
                    try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                        char[] buf = new char[512];
                        int read;
                        while ((read = reader.read(buf)) != -1) {
                            sb.append(buf, 0, read);
                        }
                    }
                }

                JSObject res = new JSObject();
                res.put("status", status);
                res.put("ok", ok);
                res.put("contentType", contentType != null ? contentType : "");
                res.put("body", sb.toString());
                call.resolve(res);
            } catch (Exception e) {
                String msg = e.getMessage();
                call.reject(msg != null && !msg.isEmpty() ? msg : e.getClass().getSimpleName());
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                    }
                }
            }
        });
    }

    @PluginMethod
    public void abortStream(PluginCall call) {
        final String id = call.getString("id");
        if (id != null) {
            final ActiveRequest req = activeRequests.remove(id);
            if (req != null) {
                req.aborted.set(true);
                final HttpURLConnection conn = req.connection;
                if (conn != null) {
                    executor.execute(() -> {
                        try {
                            conn.disconnect();
                        } catch (Exception ignored) {
                        }
                    });
                }
            }
        }
        call.resolve();
    }

    private void runStream(String id, String urlStr, JSObject headersObj, String body, ActiveRequest req) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            req.connection = conn;

            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setDoInput(true);
            conn.setUseCaches(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(120000);

            if (headersObj != null) {
                Iterator<String> keys = headersObj.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String val = headersObj.getString(key);
                    if (val != null) {
                        conn.setRequestProperty(key, val);
                    }
                }
            }

            byte[] payload = body.getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload);
                os.flush();
            }

            if (req.aborted.get()) {
                emitDone(id, true, null);
                return;
            }

            int status = conn.getResponseCode();
            boolean ok = status >= 200 && status < 300;
            String contentType = conn.getContentType();

            JSObject statusEvent = new JSObject();
            statusEvent.put("id", id);
            statusEvent.put("status", status);
            statusEvent.put("ok", ok);
            statusEvent.put("contentType", contentType != null ? contentType : "");
            notifyListeners("sseStatus", statusEvent);

            InputStream stream = ok ? conn.getInputStream() : conn.getErrorStream();
            if (stream != null) {
                try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
                    char[] buf = new char[512];
                    int read;
                    while (!req.aborted.get() && (read = reader.read(buf)) != -1) {
                        if (read > 0) {
                            JSObject chunkEvent = new JSObject();
                            chunkEvent.put("id", id);
                            chunkEvent.put("data", new String(buf, 0, read));
                            notifyListeners("sseChunk", chunkEvent);
                        }
                    }
                }
            }

            emitDone(id, req.aborted.get(), null);
        } catch (Exception e) {
            if (req.aborted.get()) {
                emitDone(id, true, null);
            } else {
                String msg = e.getMessage();
                if (msg == null || msg.isEmpty()) {
                    msg = e.getClass().getSimpleName();
                }
                emitDone(id, false, "网络连接失败：" + msg);
            }
        } finally {
            activeRequests.remove(id);
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void emitDone(String id, boolean aborted, String error) {
        JSObject doneEvent = new JSObject();
        doneEvent.put("id", id);
        doneEvent.put("aborted", aborted);
        if (error != null) {
            doneEvent.put("error", error);
        }
        notifyListeners("sseDone", doneEvent);
    }

    @Override
    protected void handleOnDestroy() {
        for (ActiveRequest req : activeRequests.values()) {
            req.aborted.set(true);
            HttpURLConnection conn = req.connection;
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
        activeRequests.clear();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
