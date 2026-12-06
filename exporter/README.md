# 拾语 Windows 聊天导出助手（内测）

面向 Windows 10 / 11 x64，适配目标为用户提供的微信 **4.2.0.53**。本地读取层固定为 Apache-2.0 开源库 [wechatauto-replica 1.3.0.3](https://github.com/fanyuantaier/wechatauto-replica)，该项目声明验证过此微信版本；拾语自己的真机导出结果仍需实测，不能据此声称所有记录或媒体均可完整提取。

## 使用

1. 登录电脑微信；手机上的历史记录需先通过微信自身迁移至电脑。
2. 解压整个程序目录，打开 `ShiyuExporter.exe`，保留 `_internal` 目录。
3. 在微信设置中打开存储位置，选择其中**包含 db_storage 的账号目录**，不要选择微信安装目录或加密备份包。
4. 点击“连接我的微信”，选择会话，预览最近 20 条。
5. 选择最多导出最近多少条（默认 5,000，上限 50,000），以及是否整理附件，点击“导出为拾语格式”。
6. 将生成的 JSON 导入拾语网页，再选择导出目录来关联附件。如果生成多个 JSON 分卷，分别导入分析。

输出为消息 JSON、`media/` 附件、导出说明和报告。每个 JSON 不超过 5 MB / 50,000 条，附件单个不超过 50 MB、总计 200 MB / 1,000 个，与网页当前限制一致。不会覆盖已有导出目录。

文字、图片、语音、文件映射为网页四类消息。视频、表情、通话等其他类型以简短占位文字保留，并在报告中计数，不把微信 XML 或协议字段写入正文；链接卡片只保留标题和描述。不把所有微信 49 类卡片都当成文件。发送人无法解析时明确标注“未知发送人”，不猜测是谁。媒体按分片和消息定位，重名文件使用独立子目录。

只整理本机已有的媒体：图片可能是压缩图或缩略图；语音优先转换 WAV，无法转换时保留 SILK；本机未下载、过期或无法解码的附件在报告中标为缺失，消息仍保留。助手不会操作微信去重新下载文件，不自动 OCR 或转写。

为适配 Supabase Free 的 50 MB 文件限制，安装包采用本地读取精简版，不捆绑 OCR、UI 自动化、视频处理环境。WXGF / HEVC 图片在系统没有可用 FFmpeg 时以原容器保留，网页可下载但暂不能预览；如需要转换可自行配置系统 FFmpeg。普通 JPEG / PNG / GIF 和本地语音读取不依赖这些组件。

## 本地数据

点击连接后，读取库会从本机登录中的微信获取数据库读取所需信息，在独立临时目录中解密读取。应用只调用数据库和本地媒体方法，不调用发送、监听、界面操作功能。显式选择账号，禁止依赖自动切换其他账号；密钥缓存仅写入本次临时目录，不写入稳定缓存目录。正常退出时清理临时目录，异常退出可能遗留 `TEMP/shiyu-export-*` 缓存，需要自行清理。导出目录包含可读的个人聊天数据，请自行保管。助手没有上传功能。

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
# 可选：复制 ZIP 到网页 public/downloads/ 进行本机下载测试
.\exporter\build.ps1 -StageForWebsite
```

`--self-test` 仅检查界面和依赖，不连接微信或读取聊天。打包输出在 `exporter/dist/`，不会进入 Git。发布前需要对 4.2.0.53 完成真实账号选择、会话预览、文字及三类媒体导出与网页导入验证。建议先用“文件传输助手”的少量测试消息进行验证。

安装包尚未签名，当前为内测程序。真机验证及安装包发布完成后，将 ZIP 上传实际下载站点，把地址配置到网页的 `VITE_APP_WINDOWS_URL`；网页会自动生成下载二维码。Android 版尚未实现。

计划部署采用 Vercel + Render + Supabase：安装包上传 Supabase Storage 的 `app-releases` 公开桶，Vercel 下载页指向其公开 HTTPS 地址。详见仓库根目录 README 的分发步骤。
