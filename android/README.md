# 拾语 Android 版（导出助手 + 伴侣应用）

面向 Android 8.0+（API 26–35），采用 Kotlin + Material 3 构建，完全在设备本地运行，不依赖 Root 权限。

## 核心功能

1. **图片 / 视频 / 语音 / 文件一键导出（免 Root）**
   - 通过 Android 标准 MediaStore 权限扫描本机微信保存的媒体目录（`Pictures/WeiXin`、`Movies/WeiXin`、`Download/WeiXin` 等），并支持通过 SAF 选择自定义文件夹。
   - 按 `media/images/`、`media/videos/`、`media/voices/`、`media/files/` 分类整理，自动生成符合拾语网页格式的 `微信媒体记录-001.json`、`导出报告.json`、`导出说明.txt` 以及可一键分享的 `.zip` 导出包。
2. **内置拾语网页工作台**
   - 内置 WebView 直接访问拾语网页，支持多文件上传导入与视频/语音内联播放。
3. **透明的隐私与平台边界**
   - 应用不包含任何上传逻辑，所有媒体原文件仅保存在本机。
   - 受 Android 系统沙盒保护，免 Root 应用无法读取微信加密文字数据库；如需导出完整文字聊天记录，请使用微信内置「聊天记录迁移到电脑」再配合拾语 Windows 桌面版导出助手。

## 本地构建与测试

需要 JDK 17+、Gradle 8.8+ 与 Android SDK（API 35）：

```bash
cd android
gradle test assembleDebug
```

构建产物位于 `android/app/build/outputs/apk/debug/app-debug.apk`。
发布签名 APK 可通过 GitHub Actions 工作流 `.github/workflows/build-apps.yml` 自动构建，并将下载地址配置至前端环境变量 `VITE_APP_ANDROID_URL` 与 `VITE_APP_ANDROID_VERSION`。
