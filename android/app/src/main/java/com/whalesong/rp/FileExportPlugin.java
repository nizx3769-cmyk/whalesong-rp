package com.whalesong.rp;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 零第三方依赖的原生文件保存插件。
 * 通过系统 ACTION_CREATE_DOCUMENT 让用户自选目录保存文本/JSON 备份，无需申请存储权限。
 */
@CapacitorPlugin(name = "FileExport")
public class FileExportPlugin extends Plugin {

    private String pendingContent;

    @PluginMethod
    public void saveTextFile(PluginCall call) {
        final String filename = call.getString("filename", "backup.json");
        final String content = call.getString("content");
        final String rawMime = call.getString("mimeType", "application/json");
        final String mimeType = rawMime.split(";")[0].trim();

        if (content == null) {
            call.reject("缺少要导出的文件内容");
            return;
        }
        if (pendingContent != null) {
            call.reject("已有导出窗口正在打开，请先完成或取消");
            return;
        }

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType.isEmpty() ? "application/json" : mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, filename);

        pendingContent = content;
        try {
            startActivityForResult(call, intent, "handleSaveFileResult");
        } catch (ActivityNotFoundException e) {
            pendingContent = null;
            call.reject("当前系统没有可用的文件保存选择器");
        } catch (Exception e) {
            pendingContent = null;
            String msg = e.getMessage();
            call.reject(msg != null && !msg.isEmpty() ? msg : "无法打开系统文件选择器");
        }
    }

    @ActivityCallback
    private void handleSaveFileResult(PluginCall call, ActivityResult result) {
        final String content = pendingContent;
        pendingContent = null;

        if (call == null) {
            return;
        }
        if (result.getResultCode() == Activity.RESULT_CANCELED || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }

        Uri uri = result.getData().getData();
        if (uri == null || content == null) {
            call.reject("未能获取目标文件位置，请重试");
            return;
        }

        try (OutputStream os = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (os == null) {
                call.reject("无法写入所选文件");
                return;
            }
            os.write(content.getBytes(StandardCharsets.UTF_8));
            os.flush();

            JSObject res = new JSObject();
            res.put("saved", true);
            res.put("cancelled", false);
            call.resolve(res);
        } catch (Exception e) {
            String msg = e.getMessage();
            call.reject("写入备份文件失败：" + (msg != null && !msg.isEmpty() ? msg : e.getClass().getSimpleName()));
        }
    }

    @Override
    protected void handleOnDestroy() {
        pendingContent = null;
        super.handleOnDestroy();
    }
}
