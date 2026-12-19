# 拾语 · 微信聊天洞察

Vue 3 + TypeScript + Vite / Python FastAPI / Supabase Auth + Postgres，或 [Neon Auth + PostgreSQL](neon/README.md)。下文默认使用 Supabase。

## 外观主题

点击右上角的调色盘，可选海盐蓝、松林绿、桃花粉、琥珀橙、星夜紫，也可以用浅色、深色或跟随系统。默认跟随系统。选定配色后会保持该外观，直到再次切换。选择保存在当前浏览器的 `shiyu-theme` 中，同站点标签页会同步。禁用本地存储时仍可临时切换。主题只影响网页显示，年度长图和导出数据保持原样。

调色盘下方的「阅读字体」可选随主题、黑体或宋体，并即时预览。松林绿、琥珀橙和星夜紫默认使用宋体，其余模式使用黑体。手动选择后，切换主题也会保留该字体。字体用于标题、回忆故事和聊天正文，导航与统计数字使用无衬线字体。偏好保存在本机浏览器的 `shiyu-font` 中。网页使用设备已有字体，缺少对应字体时由系统回退。

安装 Python Playwright 和 Chromium 后，运行 `npm run build` 和 `python3 tests/theme_browser.py` 可验证主题切换及移动端布局。

## 日常回看

- 在「回忆手记」按月份选一天，也能浏览收藏、相册、往年今天和年度回顾。手记使用整份对话，年度长图只含汇总数据。可以直接从相册关联本机附件或文件夹，预览图片和浏览器支持的视频文件。重新关联会替换当前的附件选择。
- 最近 7 / 30 天包含最后一条可见消息所在的本地自然日。自定义日期包含首尾，点击趋势柱可查看对应时段。点击词云按原文搜索，可叠加发送人、类型、日期和收藏条件。搜索还覆盖收藏备注、附件名和转写等字段，条数可能与词频不同。每页显示 50 条，可跳到最新一页。上下文显示前后各四条可见消息，返回时保留原来的页码。
- 再次导入同一对话时勾选追加，只选新增附件。按解析后的完整消息匹配，重复项保留两份中较多的次数，转写或附件信息变动会视为不同消息。合并后最多 50,000 条。
- 在「设置与帮助」主动保存本机快照。每次保存创建独立档案，修改后需再次保存。可单独删除指定快照，当前已打开的记录仍可查看。同一浏览器配置下可打开本机档案，退出云账号后仍保留。清空本机档案会移除所有快照并返回演示。下载的明文 .shiyu.json 备份（最大 32 MB）可从导入窗口恢复，包含消息、备注、隐藏词和附件信息，附件原文件需重新关联。收藏与隐藏词仅在本机使用。匿名报告移除词云和对话名，以编号替代参与者。

## 登录与找回密码

首页和下载页都需要登录。首次使用可点「去注册」，已有账号可点「忘记密码？」。无论邮箱是否注册，找回请求都使用相同的提示。收到邮件后打开链接，输入两次至少 8 位的新密码，保存后用新密码重新登录。重置页面只在内存中保留恢复会话，刷新页面、链接无效或超时后需重新申请。

在 Supabase 的 Authentication → URL Configuration 设置 Site URL，并为每个使用的站点在 Redirect URLs 中添加准确的首页、下载页和重置页地址。例如本地使用 `http://127.0.0.1:5173/`、`http://127.0.0.1:5173/download` 和 `http://127.0.0.1:5173/reset-password`。线上使用实际 HTTPS 域名。保持 Reset Password 邮件模板使用 `{{ .ConfirmationURL }}`，由 Supabase 验证邮件链接并按默认 implicit 流程回跳。部署需将 `/reset-password` 重写到前端入口，仓库中的 vercel.json 已包含该规则。详见 [Supabase 回跳地址配置](https://supabase.com/docs/guides/auth/redirect-urls)。

本地浏览器回归测试需要 Python Playwright 和 Chromium。在根目录安装前端依赖后执行 `python3 tests/auth_browser.py`。脚本构建临时前端，用虚构账号模拟认证接口和邮件回跳，拦截外部请求。真实邮件投递和跳转需另行在测试项目确认。

## 本地启动

1. 在根目录执行 npm install。
2. 复制 .env.example 为 .env.local，填入 Supabase URL 和 anon/publishable key。
3. 在 Supabase SQL Editor 执行 supabase/schema.sql，启用 Email Auth，按上文配置邮件回跳地址。
4. 执行 npm run dev，登录后可使用演示数据或导入 JSON/TXT。默认在浏览器内存中分析，刷新后清除未保存的记录。
5. 在 backend 目录建立虚拟环境：python -m venv .venv；激活后 pip install -r requirements.txt。
6. 复制 backend/.env.example 为 backend/.env，填入同一 Supabase 项目的 URL 和 anon/publishable key。在 backend 目录执行 uvicorn app.main:app --reload。
7. Vite 将 /api 转发到 localhost:8000。登录后可保存、打开、删除云端记录，数据库通过 RLS 隔离用户。前后端均不使用 service role 密钥。

## 导入格式

单次聊天记录文件不超过 5 MB、50,000 条消息，接受 UTF-8 JSON/TXT。支持文字、图片、语音和文件消息；不直接读取微信加密数据库或备份包。

JSON: [{"sender":"我","timestamp":"2026-11-01T10:30:00+08:00","content":"周末一起去看展吧"}]

TXT: 每条消息以“2026-11-01 10:30:00 我: 周末一起去看展吧”开始，后续行归入上一条消息。

支持 JSON 字段别名 name/time/text。无时区时间按浏览器本地时间解释，建议使用带时区的 ISO 8601。使用你已有的导出工具导出后再导入；不要上传原始聊天到公共仓库。

### 图片、语音与文件

JSON 消息增加可选的 `type`：`text`、`image`、`audio`、`file`，其中 `voice` 会转换为 `audio`；也接受对应中文类型和微信常见的 1 / 3 / 34（文字 / 图片 / 语音）。未指定类型时，普通文字保持兼容，独立的 `[图片]`、`[语音]`、`[音频]`、`[文件]` 占位消息自动分类，TXT 同样支持。其他类型会提示暂不支持，避免错误归类。

```json
{
  "sender": "我",
  "timestamp": "2026-11-01T10:30:00+08:00",
  "type": "audio",
  "attachment": {
    "name": "周末计划.mp3",
    "path": "media/周末计划.mp3",
    "mimeType": "audio/mpeg",
    "size": 124000,
    "duration": 12.5
  },
  "transcript": "周末一起去公园吧"
}
```

非文字消息可省略 `content`；图片识字结果或文件正文使用 `extractedText`，语音转写使用 `transcript`。这些字段接收导出工具已有的文本，本项目尚不自动 OCR、转写语音或解析 PDF / Office 正文。`duration` 单位为秒，`size` 为字节，仅统计记录中已提供的值。

导入时可附选本地附件或附件文件夹，也可在“聊天记录”页面重新关联。单个附件最大 50 MB，总计 200 MB、最多 1,000 个。`attachment.path` 使用相对路径，如 `media/晚霞.jpg`；选择文件夹产生的最外层目录名可自动匹配。仅提供 `attachment.name` 时按唯一文件名匹配；重名文件请提供路径并选择文件夹，找不到文件时保留消息及统计。重新选择会替换当前附件集合。

常见栅格图片可预览，浏览器支持的音频格式可播放，所有关联附件均可下载。微信原始 SILK / AMR 音频可能需要先转换为 MP3 / WAV 等浏览器支持的格式。附件网址、绝对路径、上级目录不被接受；程序不会自动访问外部附件链接。未识别的格式仅提供下载。

附件原文件只在浏览器内使用，不上传云端。云端保存消息类型、附件名称/路径/大小/时长、消息文字及已有转写/正文；刷新、切换记录、退出登录后，原文件需要重新选择。消息存在 JSONB 中，无需修改现有 Supabase 表结构。可用 `examples/multimedia.json` 试用四类消息，附件示例路径需关联自己的文件。

## App 下载入口与二维码

网页侧栏“下载导出助手”和导入弹窗均可进入 `/download` 下载页，支持 Windows / Android 独立发布。二维码在浏览器本地生成，不调用外部二维码服务。

安装包实际发布后，在 `.env.local` 或 Vercel 环境变量中设置 `VITE_APP_WINDOWS_URL`、`VITE_APP_ANDROID_URL`，并可设置对应的 `VITE_APP_WINDOWS_VERSION` / `VITE_APP_ANDROID_VERSION`，然后重启开发服务或重新构建部署。下载链接接受 HTTPS 地址或同站 `/downloads/...` 路径；同站路径会按访问站点的域名生成二维码，确保手机扫描时指向部署站点。本地测试可使用 localhost / 127.0.0.1 的 HTTP 地址，但手机无法访问电脑的 localhost，实际扫码下载请使用手机可访问的 HTTPS 站点。

没有配置真实链接时显示“暂未发布”，不会生成不可用二维码或虚构安装包。Windows 包需在电脑上运行，Android 安装包在微信内可能需要改用系统浏览器下载。Windows 导出助手的源码、构建脚本及使用说明见 [exporter/README.md](exporter/README.md)；真机导出验证与安装包发布完成后再配置正式下载地址。Android 版暂未实现。

## 分析口径

总消息数、文字字符数、活跃天数、参与者占比、随时间跨度按日、周、月或年汇总的趋势、按星期和小时的热力图、关键词频次，以及四类消息数量、已知语音时长、转写/提取正文字符数。多媒体消息计入消息总数，文字字符数仅统计文字消息；关键词使用消息文字和已有转写/正文，排除多媒体占位符和附件名称。词云在本机按标点、空白和文字类型划分边界。2 至 10 字的中文片段在当前范围内出现至少两次时，按完整短句计数；独立的句尾语气词（如「呀」）可略去。超过 10 字的不同长句中，连续两个多字词在至少三种长句中出现时可合计为短语。其余中文片段使用浏览器 Intl.Segmenter 分词，旧浏览器回退到本地词表。每处只计短句或其中的词，不重复投票。链接、账号标记、独立敷衍回复、通话状态和表情名不参与统计。比如虚构对话两次提到「给妈妈买蛋糕」，词云会显示该短句 2 次。长句中反复出现的局部表达可能仍会拆开，方言和新词的边界也可能有误；系统不推断同义词。日期范围会同时影响所有图表和通话页，类型、发送人和消息搜索仅影响消息列表。撤回通知（包括「你撤回了一条消息」、带名字的撤回提示，以及仍含 revokemsg XML 的系统消息）不进入消息数、参与者占比、图表和聊天记录；若某位发送人只出现在撤回通知里，也不会被算作参与者。通话页按一次通话计数：同一个非 0 的 roomid 先出现「已在其它设备接听」、后又有「通话时长」或「通话中断」时只算一次，时长、合计、中位和最长都取这一次自己的时间，不把两条相加。时长优先读状态里的时间，没有时才用大于 0 的 duration。voipinvitemsg 邀请不计入次数，也不参与最长时长。演示数据为固定种子生成的虚构对话，包含三类多媒体示例。

## 部署

1. 把此目录作为独立 Git 仓库推送到 GitHub，不要提交 .env 文件。
2. Render 新建 Blueprint，读取根目录 render.yaml，设置 SUPABASE_URL 和 SUPABASE_ANON_KEY。health 接口为 /api/health。
3. 将 vercel.json 中 YOUR-RENDER-SERVICE 替换为实际 Render 服务名。
4. 在 Vercel 导入同一仓库，框架 Vite，构建 npm run build，输出 dist，设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY。
5. 将 Vercel 域名添加到 Supabase Auth URL Configuration，并重新构建前端。
6. 检查登录、邮件回跳、导入、保存、刷新后打开、删除，以及两个账号之间的数据隔离。

### Vercel + Render + Supabase 的 App 分发

网页与下载页部署在 Vercel；Render 只处理现有 `/api`；Supabase Auth / Postgres 保存账号和聊天，Storage 的独立公开桶 `app-releases` 存放可公开下载的安装包。公开桶中不要放用户聊天或附件。Render 默认文件系统会在重新部署、重启时丢失文件，安装包直接从 Storage 下载，不经过 Render。[Render 磁盘说明](https://render.com/docs/disks)

Windows 精简内测 ZIP 已按 Supabase Free 单文件 **50 MB** 限制构建，构建脚本会检查包大小；读取层只包含数据库和本地媒体所需模块，不捆绑 OCR、界面自动化及视频转换环境。[Supabase 文件限制](https://supabase.com/docs/guides/storage/uploads/file-limits)

正式分发步骤：

1. 对 Windows 内测程序完成真实微信导出及网页导入验证。
2. 在 Supabase Dashboard 创建 `app-releases` 公开桶，或执行 `supabase/app-releases.sql`。如已有同名桶，先检查其用途与可见性；脚本不会修改已有桶。安装包通过 Dashboard 上传，不向普通用户开放上传策略。
3. 将 `exporter/dist/shiyu-exporter-windows.zip` 上传至 `windows/0.1.0-preview/shiyu-exporter-windows.zip`。
4. 复制公开下载链接，例如 `https://YOUR-PROJECT.supabase.co/storage/v1/object/public/app-releases/windows/0.1.0-preview/shiyu-exporter-windows.zip?download=shiyu-exporter-windows.zip`。
5. 在 Vercel 设置 `VITE_APP_WINDOWS_URL` 为该链接、`VITE_APP_WINDOWS_VERSION=0.1.0-preview`，重新部署后访问 `/download`，检查下载按钮及扫码。Android 地址保持空白，直到 APK 实际发布。[Supabase 下载说明](https://supabase.com/docs/guides/storage/serving/downloads)

本机测试可运行 `exporter/build.ps1 -StageForWebsite` 将 ZIP 放入 `public/downloads/`，再用 `VITE_APP_WINDOWS_URL=/downloads/shiyu-exporter-windows.zip` 启动开发服务。ZIP、Python 环境和打包结果均不进入 Git；Vercel CLI 额外通过 `.vercelignore` 排除这些文件。正式安装包单独上传 Storage，Vercel 构建不依赖安装包文件。

Vercel 重写会把 /api 请求代理到 Render，SPA 路由回退到 index.html。Render 使用 uvicorn 绑定 0.0.0.0:$PORT。生产地址和账号密钥需由实际平台提供，仓库默认未部署。

官方参考：[Vercel rewrites](https://vercel.com/docs/routing/rewrites)、[Render FastAPI](https://render.com/docs/deploy-fastapi)、[Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)。

## 当前边界

统计计算在前端；后端负责验证 Supabase 登录及持久化，消息以 JSONB 按单次会话存储。适合第一版小规模使用；更大数据集应拆分消息表、分页及异步分析任务。云端 API 请求上限 10 MB，前端源文件上限 5 MB；展开后的 JSON 超限时会拒绝保存。导出报告为 JSON。

## 本机 Python 与验证

已找到本机 Python 3.12.13：C:\Users\86151\.local\bin\python3.12.exe。当前 python 命令是 Windows 商店占位，py 启动器没有登记这个解释器。无需重装；项目已在 backend/.venv 建立隔离环境。

在项目根目录启动后端（PowerShell）：

    .\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload

建议在 backend 目录运行以下命令，以便加载该目录的 .env：

    .\.venv\Scripts\python.exe -m uvicorn app.main:app --reload

验证：根目录 npm test、npm run build；backend 目录 .\.venv\Scripts\python.exe -m unittest test_api -v。后端测试模拟数据库，不等于已验证真实 Supabase 配置及 RLS。examples/chat.json 可用于真实文件导入体验。

趋势图补齐没有消息的日期。跨度不超过 90 天时按日展示，之后按七天、自然月或自然年汇总。

### 首页回忆时间线与演示

「那些值得记住的日子」按当前日期范围在本机挑选回忆，优先展示手动命名、收藏、有独特原话或照片的日子，按日期倒序排列。标题取自收藏备注、聊天摘录或照片提示，点击即可查看当天记录。编辑时清空标题可恢复自动标题。保存本机快照或下载备份可保留标题，追加导入也会保留。标题不随云端聊天上传。

演示附件仅为演示对话加载。湖边晚霞来自 Tejas0012 的 [Sunset Lake Nature](https://commons.wikimedia.org/wiki/File:Sunset_Lake_Nature.jpg)（CC0），语音使用 Piper zh_CN-huayan-medium 离线合成，清单和两通电话均为虚构示例。
