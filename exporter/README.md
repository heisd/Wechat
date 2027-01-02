# 拾语 Windows 聊天与媒体导出助手（v0.2.0）

面向 Windows 10 / 11 x64，适配目标为电脑微信 **4.2.0.53**。本地读取层固定为 Apache-2.0 开源库 [wechatauto-replica 1.3.0.3](https://github.com/fanyuantaier/wechatauto-replica)。

## v0.2.0 升级亮点

- **一键导出图片 / 视频 / 语音 / 文件**：
  - 支持自由勾选要导出的媒体类型（默认全选：图片、视频、语音转 WAV、文件）；
  - 提供「**一键导出聊天与媒体**」与「**仅一键导出图片/视频/语音**」两种模式；
  - 媒体自动按 `media/images/`、`media/videos/`、`media/voices/`、`media/files/` 分类目录保存，既方便直接浏览，也 100% 兼容拾语网页关联与在线播放。
- **自动查找微信账号目录**：内置只读扫描常见文档路径（`Documents/xwechat_files`、`Documents/WeChat Files`），一键定位含 `db_storage` 的账号目录。
- **视频消息一等支持**：解析微信 43 类视频消息与 `<videomsg playlength>` 时长，调用只读本地视频提取（本机已缓存的 MP4 可直接在拾语网页在线播放）。

## 使用步骤

1. 登录电脑微信；手机上的历史记录需先通过微信自身迁移至电脑。
2. 解压整个程序目录，打开 `ShiyuExporter.exe`，保留 `_internal` 目录。
3. 点击「自动查找」或手动选择包含 `db_storage` 的账号目录，点击「连接我的微信」。
4. 选择会话、勾选需要导出的媒体类型（默认已全选图片/视频/语音/文件），点击「一键导出聊天与媒体」或「仅一键导出图片/视频/语音」。
5. 回到拾语网页，选择生成的 JSON 文件，再关联整个导出目录，即可在网页中预览图片、在线播放视频与语音。

## 数据与限制说明

- 每个 JSON 分卷不超过 5 MB / 50,000 条，附件单个不超过 50 MB、总计 200 MB / 1,000 个，与拾语网页完全一致。
- 仅整理本机已缓存的媒体：图片支持本地解密；语音自动转换为 24kHz WAV（无法转换时保留 SILK）；视频仅在本地已缓存 MP4 时提取；未缓存或过期的媒体在 `导出报告.json` 中标为缺失，消息记录仍完整保留。
- 助手仅调用只读数据库和本地媒体接口，无上传功能，不操作微信界面。临时解密目录在正常退出时自动清理。

## 开发与构建

在仓库根目录（PowerShell）：

```powershell
.\backend\.venv\Scripts\python.exe -m venv exporter/.venv
.\exporter\.venv\Scripts\python.exe -m pip install -r exporter/requirements.txt
.\exporter\.venv\Scripts\python.exe exporter/app.py
.\exporter\.venv\Scripts\python.exe exporter/app.py --self-test
Push-Location exporter
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
Pop-Location
.\exporter\build.ps1
```

也可直接推送 `v*` 标签或在 GitHub Actions 手动运行 `.github/workflows/build-apps.yml`，同时构建 Windows ZIP 与 Android APK。
