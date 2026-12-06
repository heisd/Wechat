# 拾语 · 微信聊天洞察

Vue 3 + TypeScript + Vite / Python FastAPI / Supabase Auth + Postgres。

## 本地启动

1. 在根目录执行 npm install，然后 npm run dev。
2. 可直接使用演示数据或导入 JSON/TXT；离线分析在浏览器内存中完成，刷新后清除。
3. 云端功能：复制 .env.example 为 .env.local，填入 Supabase URL 和 anon/publishable key。
4. 在 Supabase SQL Editor 执行 supabase/schema.sql，启用 Email Auth。注册需要邮件确认时，配置 Auth URL Configuration 的站点 URL 和允许的重定向 URL。
5. 在 backend 目录建立虚拟环境：python -m venv .venv；激活后 pip install -r requirements.txt。
6. 复制 backend/.env.example 为 backend/.env，填入同一 Supabase 项目的 URL 和 anon/publishable key。在 backend 目录执行 uvicorn app.main:app --reload。
7. Vite 将 /api 转发到 localhost:8000。登录后可保存、打开、删除云端记录，数据库通过 RLS 隔离用户。前后端均不使用 service role 密钥。

## 导入格式

单次文件不超过 5 MB、50,000 条消息。仅接受 UTF-8 JSON/TXT；不直接读取微信加密数据库、备份包、语音或图片。

JSON: [{"sender":"我","timestamp":"2026-11-01T10:30:00+08:00","content":"周末一起去看展吧"}]

TXT: 每条消息以“2026-11-01 10:30:00 我: 周末一起去看展吧”开始，后续行归入上一条消息。

支持 JSON 字段别名 name/time/text。无时区时间按浏览器本地时间解释，建议使用带时区的 ISO 8601。使用你已有的导出工具导出后再导入；不要上传原始聊天到公共仓库。

## 分析口径

总消息数、字符数、活跃天数、参与者占比、按日趋势、按星期和小时的热力图、关键词频次。中文关键词采用相邻二字片段并过滤部分停用词，不是语义模型；不提供未经证实的情感或关系判断。日期范围会同时影响所有图表，消息搜索仅影响消息列表。演示数据为固定种子生成的虚构对话。

## 部署

1. 把此目录作为独立 Git 仓库推送到 GitHub，不要提交 .env 文件。
2. Render 新建 Blueprint，读取根目录 render.yaml，设置 SUPABASE_URL 和 SUPABASE_ANON_KEY。health 接口为 /api/health。
3. 将 vercel.json 中 YOUR-RENDER-SERVICE 替换为实际 Render 服务名。
4. 在 Vercel 导入同一仓库，框架 Vite，构建 npm run build，输出 dist，设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY。
5. 将 Vercel 域名添加到 Supabase Auth URL Configuration，并重新构建前端。
6. 检查登录、邮件回跳、导入、保存、刷新后打开、删除，以及两个账号之间的数据隔离。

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

趋势图按真实日期间隔绘制，缺少消息的日期为零；跨度超过 90 天时聚合到最多 90 个等宽时间段。
