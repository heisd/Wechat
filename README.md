# 拾语 · 微信聊天洞察

Vue 3 + TypeScript + Vite 前端 / Python FastAPI 后端 / [Neon Auth + PostgreSQL](neon/README.md)（或 Supabase Auth + Postgres）/ Windows 桌面版与 Android 手机版导出助手。

## 核心能力

- **Apple HIG 视觉与响应式布局**：采用 8pt 空间网格、Liquid Glass 磨砂导航与控件层、滚动边缘过渡、分段控制器、安全区适配（`viewport-fit=cover`）及移动端悬浮底部标签栏；支持 8 套外观主题（跟随系统、浅色、深色、海盐蓝、松林绿、桃花粉、琥珀橙、星夜紫）与 3 种阅读字体（随主题、黑体、宋体）。
- **网页端直接预览图片并在线播放视频与语音**：支持 `text`、`image`、`video`、`audio`、`file` 五类消息；在「聊天记录」与「回忆相册」中关联本地导出目录后，可直接查看原图、内联播放视频（MP4 / WebM / MOV 等）与语音（WAV / MP3 / M4A / OGG 等），支持演示模式一键体验图片 + 视频 + 语音播放。所有媒体原文件仅留在本机浏览器，不上传云端。
- **双端导出助手（图片 / 视频 / 语音一键导出）**：
  - **Windows 桌面版（[exporter/](exporter/README.md) · v0.2.0）**：适配电脑微信 4.2.0.53，支持自动查找账号目录、自由勾选媒体类型，提供「一键导出聊天与媒体」和「仅一键导出图片/视频/语音」，语音自动转 WAV，按 `media/{images,videos,voices,files}` 分类导出。
  - **Android 手机版（[android/](android/README.md) · v0.2.1）**：原生 Kotlin + Material 3 应用（Android 8.0+，免 Root），支持选择/新建归属用户（含系统通讯录选人与常用用户管理）、按时间与来源目录勾选本机微信图片、视频、语音与文件，一键打包为归属该用户的拾语 JSON + ZIP 包，并内置拾语网页工作台支持直接导入与音视频播放。
- **账号认证与云端存储**：支持 [Neon Auth（邮箱 + 6 位数字验证码注册/登录 + 找回密码）](neon/README.md) 与 Supabase Auth 双路径；云端采用 PostgreSQL + 行级访问策略（RLS）严格隔离不同账号数据。

---

## 账号登录、6 位邮箱验证码注册与找回密码

首页和下载页均受登录保护，系统根据环境变量自动选择认证提供方：

- **Neon Auth 模式（推荐，配置 `VITE_NEON_AUTH_URL` 时启用）**：
  - 点击「去注册」填写邮箱与密码后，自动进入 6 位数字验证码验证页（也可直接点「已有验证码？去输入验证码」）；支持重发验证码与 429 频率保护；
  - 若使用尚未验证的邮箱尝试登录，会自动跳转至验证码输入页完成验证并直接进入工作区；
  - 找回密码支持邮件重置链接 `/reset-password`，配置说明详见 [neon/README.md](neon/README.md)。
- **Supabase 模式（未配置 `VITE_NEON_AUTH_URL` 时的回退路径）**：
  - 使用 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`，在 Supabase Authentication → URL Configuration 配置首页、`/download` 与 `/reset-password` 回跳地址。

---

## 网页导入格式与音视频播放

单次聊天记录文件上限 **5 MB / 50,000 条消息**，接受 UTF-8 编码的 JSON 或 TXT；附件单文件上限 **50 MB**、单次关联总计 **200 MB / 1,000 个**。

### 支持的消息类型

JSON 的 `type` 支持 `text`、`image`、`video`、`audio`、`file`（`voice` 自动映射为 `audio`，也兼容中文名与微信数字类型 `1 / 3 / 34 / 43`）；TXT 同样支持 `[图片]`、`[视频]`、`[语音]`、`[音频]`、`[文件]` 占位行自动分类。

```json
[
  {
    "sender": "我",
    "timestamp": "2026-11-01T10:30:00+08:00",
    "type": "video",
    "attachment": {
      "name": "日落骑行.mp4",
      "path": "media/videos/000001/日落骑行.mp4",
      "mimeType": "video/mp4",
      "size": 1048576,
      "duration": 12.5
    }
  },
  {
    "sender": "小满",
    "timestamp": "2026-11-01T10:31:00+08:00",
    "type": "audio",
    "attachment": {
      "name": "周末计划.wav",
      "path": "media/voices/000002/周末计划.wav",
      "mimeType": "audio/wav",
      "size": 124000,
      "duration": 8.0
    },
    "transcript": "周末一起去公园吧"
  }
]
```

- **在线播放与预览**：在导入弹窗或「聊天记录 / 回忆相册」中选择导出助手生成的整个导出目录后，网页按相对路径自动匹配附件：
  - 图片：JPEG / PNG / GIF / WebP / AVIF / BMP 直接预览并可查看原图；
  - 视频：MP4 / WebM / MOV / M4V / OGV 直接使用内置 `<video>` 控件在线播放（支持 `playsinline`）；
  - 语音：WAV / MP3 / M4A / AAC / OGG / OPUS / FLAC 直接使用内置 `<audio>` 控件在线播放（Windows 导出助手会自动将微信 SILK 语音转为浏览器通用的 WAV）；
  - 所有已关联附件均支持一键下载；附件原文件只在浏览器本地使用，绝不上传云端。

---

## 日常回看与分析口径

- **回忆手记**：提供「回忆日历 / 收藏瞬间 / 回忆相册 / 那年今日 / 年度回顾」分段视图，相册同时展示图片与视频，年度回顾支持导出长图。
- **数据概览与趋势**：统计总消息数、活跃天数、文字字符数、高峰时段、五类消息分布（文字 / 图片 / 视频 / 语音 / 文件）、已知语音与视频时长、按日/周/月/年趋势图、7×24 活跃热力图与本地分词短句词云。
- **通话与撤回过滤**：撤回通知自动隐藏不计入统计；通话页按 `roomid` 合并去重，区分接通、未接通与拨出方向，统计合计/中位/最长单次通话时长。
- **本机档案与增量追加**：支持浏览器本机快照、明文 `.shiyu.json` 备份（最大 32 MB）、同名对话增量追加去重与匿名统计报告导出。

---

## 双端导出助手下载与构建

网页侧栏「下载导出助手」（`/download`）提供 Windows 与 Android 两个独立下载卡片及本地生成的下载二维码：

| 平台 | 源码目录 | 核心能力 | 环境变量 |
| --- | --- | --- | --- |
| **Windows 桌面版** | [exporter/](exporter/README.md) | 自动查找微信目录，一键导出文字 + 图片 / 视频 / 语音（转 WAV）/ 文件 | `VITE_APP_WINDOWS_URL`、`VITE_APP_WINDOWS_VERSION` |
| **Android 手机版** | [android/](android/README.md) | 免 Root 选择归属用户/通讯录选人，按时间与来源勾选或一键打包微信图片 / 视频 / 语音 + 内置拾语网页播放 | `VITE_APP_ANDROID_URL`、`VITE_APP_ANDROID_VERSION` |

### 自动化构建与发布（GitHub Actions）

仓库已配置 [.github/workflows/build-apps.yml](.github/workflows/build-apps.yml)：
- 手动触发或推送 `v*` 版本标签（如 `git tag v0.2.0 && git push origin v0.2.0`），将自动构建 `shiyu-exporter-windows.zip` 与 `shiyu-android.apk` 并发布至 GitHub Releases。
- 将生成的 Release 公开 HTTPS 下载地址配置到 Vercel 环境变量 `VITE_APP_WINDOWS_URL`、`VITE_APP_ANDROID_URL` 及对应版本号，重新部署后 `/download` 页即可直接下载与扫码安装。

### 本地源码构建

- **Android APK**（需要 JDK 17+、Gradle 8.8+、Android SDK API 35）：
  ```bash
  cd android
  gradle test assembleDebug
  # 输出：android/app/build/outputs/apk/debug/app-debug.apk
  ```
- **Windows EXE / ZIP**（Windows PowerShell）：
  ```powershell
  .\exporter\build.ps1
  # 输出：exporter/dist/shiyu-exporter-windows.zip
  ```

---

## 本地开发与部署

### 1. 前端（Vite + Vue 3）
```bash
npm ci
cp .env.example .env.local
# 填入 VITE_NEON_AUTH_URL（推荐）或 VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
npm run dev
```

### 2. 后端（FastAPI）
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env
# 填入 NEON_AUTH_URL + NEON_DATABASE_URL（或 SUPABASE_URL + SUPABASE_ANON_KEY）
uvicorn app.main:app --reload
```

### 3. 生产部署（Vercel + Render + Neon）
- **Vercel**：导入仓库，框架选 Vite，配置 `VITE_NEON_AUTH_URL`（以及可选的 `VITE_APP_WINDOWS_URL` / `VITE_APP_ANDROID_URL`）。[vercel.json](vercel.json) 已将 `/api/*` 代理至 Render 后端并处理 SPA 路由重写。
- **Render**：读取根目录 [render.yaml](render.yaml)，配置 `NEON_AUTH_URL` 与 `NEON_DATABASE_URL`（使用 `shiyu_app` 成员的专用数据库角色；详见 [neon/README.md](neon/README.md)），健康检查路径为 `/api/health`。

---

## 测试校验

```bash
# 前端单元测试（34 项）与类型构建
npm test
npm run build

# 后端单元测试（API + Neon JWT/RLS）
cd backend && python3 -m unittest test_api test_neon

# Windows 导出助手单元测试
cd exporter && python3 -m unittest discover -s tests -v

# Android 导出核心单元测试与 APK 构建
cd android && gradle test assembleDebug

# Playwright 浏览器端到端测试（需 Playwright + Chromium）
python3 tests/auth_browser.py
python3 tests/theme_browser.py
python3 tests/neon_browser.py
```

---

## 演示素材声明

演示附件仅为演示对话加载：湖边晚霞来自 Tejas0012 的 [Sunset Lake Nature](https://commons.wikimedia.org/wiki/File:Sunset_Lake_Nature.jpg)（CC0），语音使用 Piper `zh_CN-huayan-medium` 离线合成，演示视频由该 CC0 图片与离线语音合成，清单与两通电话均为虚构示例。
