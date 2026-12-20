# 鲸歌 · 极简角色扮演（Whalesong RP Web / PWA）

专为新手打造的零门槛 AI 角色扮演网页应用：不用折腾酒馆（SillyTavern）、正则、槽位或服务器数据库，只需 **3 步**：

1. 填入你的 **DeepSeek API Key**（仅保存在浏览器本地）；
2. 选择内置预设（默认 **鲸歌·大肥鱼 v1.0.2 DeepSeek 特化版**，也可一键切换 **伊薇娅·织语 v1.1.1**）；
3. 上传整份 **`.docx`（Word）/ `.txt` / `.md`** 文档，或直接把人设、语气口吻、世界观、防出戏规则、开场白整篇粘贴进来（无需拆分格式），直接开始对话。

> 声明：内置预设用于提升小说式叙事、防重复与人物连贯性，**不绕过** DeepSeek 或任何模型服务商自身的内容审核限制。预设含成年虚构角色亲密叙事指导，仅供成年人使用。

---

## 一、本地直接运行（电脑 + 同一 Wi-Fi 手机也能用）

需要 Node.js 18+（推荐 20/22/24）。

```bash
npm install
npm run dev
```

打开终端显示的 `http://localhost:5173` 即可开聊（内置了无状态 `/api/chat` 本地转发代理，自动避开浏览器 CORS 限制，不需要额外起后端）。

同一 Wi-Fi 下，手机浏览器访问终端里的 `Network` 地址（例如 `http://192.168.x.x:5173`）也可直接使用。

---

## 二、打包安卓 `.apk`（免装 Android Studio，GitHub Actions 云端自动出包）

项目已接入 **Capacitor 8** 和内置零依赖原生插件 `SseStreamPlugin.java`（基于 `HttpURLConnection`）：
- **真正 0 服务器、0 代理、0 域名、0 CORS**：手机在 4G/5G 下直接流式连接 DeepSeek；
- 不依赖内置 `CapacitorHttp` 缓冲，保留逐字打字机效果和即时「停止生成」。

### 操作步骤（只需 4 步）

1. 在 GitHub 上新建一个空仓库（Public 或 Private 都可以，Private 仓库同样有免费 Actions 分钟数）。
2. 在本项目目录推送代码（本地没有 API Key，`.gitignore` 已自动排除 `node_modules` / `dist` / `*.apk` / 签名文件）：
   ```bash
   cd C:\Users\Administrator\.gemini\antigravity\scratch\whalesong-rp
   git init
   git branch -M main
   git add .
   git commit -m "init whalesong rp android"
   git remote add origin https://github.com/你的用户名/你的仓库名.git
   git push -u origin main
   ```
3. 打开 GitHub 仓库顶部的 **Actions** 标签页，等待 **`Build Android APK`** 跑完（通常 2–4 分钟，显示绿色对勾）。
4. 点进这次运行记录，在底部 **Artifacts** 里下载 **`whalesong-rp-debug-apk`**，解压出 `whalesong-rp-debug.apk` 传到安卓手机直接安装即可。
   *(如果推送 `v1.0.0` 这类 tag，工作流还会自动把 APK 挂到仓库的 Releases 页面，方便直接发链接给别人下载。)*

> **更新说明**：Debug 包可以一直覆盖安装你自己的版本；若未来想正式公开发布，建议在 GitHub Secrets 中配置自己的签名 keystore。

---

## 三、网页版部署到公网（iPhone / 电脑浏览器通用）

本仓库自带两套 **无状态字节流转发** 脚本（不存 Key、不解析对话、不落盘）：

### 方案 A：Cloudflare Pages + Worker（推荐，免费 10 万次/天）

1. 前端构建：`npm run build`，将 `dist/` 部署到 Cloudflare Pages；
2. 转发函数：在项目目录执行 `npx wrangler deploy` 部署 `worker/index.ts`（配置见 `wrangler.toml`）；
3. **安全必做**：在 `wrangler.toml` 的 `[vars]` 里设置 `ALLOWED_ORIGINS = "https://你的前端域名"`，防止被其他网站借用代理额度；如需支持 OpenRouter / 硅基流动 / Venice，再按需加入 `ALLOWED_UPSTREAM_HOSTS`；
4. 在网页「设置 → 高级设置 → 转发接口地址」里填入你的 Worker URL（或将两者绑定到同域 `/api/chat`）。

### 方案 B：Vercel 一体化

直接把项目导入 Vercel 即可，前端构建 `dist/` 与 `api/chat.ts`（Edge Function，同域 `/api/chat`）会自动一起部署。  
同样建议设置环境变量 `ALLOWED_ORIGIN = "https://你的前端域名"`。

> 提醒：iOS Safari 偶尔会清理长期未打开网页的本地存储（IndexedDB），请提醒用户定期在「设置 → 备份与恢复」中导出 JSON。

---

## 三、核心特性

- **内置最新预设**：`鲸歌·大肥鱼 v1.0.2（DeepSeek 特化版）` 与 `伊薇娅·织语 v1.1.1`，并支持导入任意 Tavo / SillyTavern Chat Completion 预设 JSON。
- **自动吃满前缀缓存**：按 `prompt_order` 把固定规则与角色设定合并放在 `chatHistory` 之前，降低长对话 token 成本。
- **整份设定直入（零拆解负担）**：纯浏览器解析 `.docx`（基于 `fflate` 解压 `word/document.xml`）、`.txt`、`.md` 或大段粘贴文本，原文完整保留给模型（避免正则误拆丢信息），自动猜标题、预览识别到的开场白、统计字数与估算 token（旧版二进制 `.doc` 请另存为 `.docx` 或复制粘贴）。
- **新手友好交互**：暖纸/夜读双主题、动作（`*斜体*`）与“对白”自然分区渲染、思考过程折叠、一键切人称/原话保留/续写/重写/编辑/删除、本地多角色多会话、一键备份与恢复。
- **开放兼容**：默认 DeepSeek 官方 `deepseek-flash`（当前对应 **`DeepSeek-V4.1-Flash-1214`**，与鲸歌 v1.0.2 调校基准一致；旧 `deepseek-chat` 已下线），在折叠的「高级设置」里可随时切换 `deepseek-v4-pro` 或其他 OpenAI 兼容 API。

---

## 四、致谢与许可

内置预设 JSON 原文件来自开源社区项目 [AozoraCynthiAStudio/Aozora-Tavo-Novel-Presets](https://github.com/AozoraCynthiAStudio/Aozora-Tavo-Novel-Presets)，遵循 **MIT License**（`Copyright (c) 2026 AozoraCynthiA`），完整许可文本见 `src/presets/UPSTREAM_MIT_LICENSE.txt`。
