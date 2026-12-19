# 启用 Neon

默认仍使用 Supabase。Neon 模式同时切换账号和会话存储。现有 Supabase 密码、用户 ID、聊天记录和安装包不会自动迁移。切换前备份旧库，另行核对账号归属和数据映射，不要仅凭邮箱匹配旧记录。

1. 在 Neon 控制台选择已认领的项目和分支。拾语的初始库已执行过 [schema.sql](schema.sql)，只在全新空库执行一次。为服务端使用专用的非管理员登录角色，授予该角色 `shiyu_app` 成员资格。不要在浏览器中使用数据库凭据。
2. 在同一个分支启用 [Neon Auth](https://neon.com/docs/cli/neon-auth) 的邮箱密码登录，配置邮件发送和可信来源，正式站为 `https://wechat-iota-two.vercel.app`。验证注册确认和 `/reset-password` 回跳。复制完整的公开 Auth URL，保留数据库路径和末尾的 `/auth`。
3. 先在独立测试环境的后端设置 `NEON_AUTH_URL` 和 `NEON_DATABASE_URL`，后者使用认领后签发的 PostgreSQL 连接串，仅存入服务端密钥设置。两项只配置一项时，后端拒绝云端读写。安装 backend/requirements.txt，在 backend 目录运行 `python check_neon.py`，只读检查数据库、权限、行级安全和签名公钥。`/api/health` 仅表示配置状态。
4. 在前端设置 `VITE_NEON_AUTH_URL` 为相同的公开 Auth URL，重新构建。确认 Vercel 的 `/api` 代理指向配套的 Render 服务，仓库 vercel.json 的示例地址需替换。前后端必须使用同一认证提供方。后端通过 [Neon 公钥](https://neon.com/docs/auth/guides/plugins/jwt) 验证 JWT，使用其 sub 设置事务内的用户身份，执行带用户过滤的参数化查询。
5. 用两个测试账号验证注册、邮件、重置、退出、跨账号隔离和删除后再协调上线。回滚时移除三项 Neon 配置、恢复原 Supabase 配置并重新部署前后端。回滚不会复制 Neon 上的新数据，切换期间请暂停写入。

## 测试

- 在项目根目录运行 `npm ci`、`npm test`、`npm run build`，安装 Python Playwright 和 Chromium 后运行 `python3 tests/neon_browser.py`。浏览器测试使用模拟认证与邮件，不需要真实项目密钥。
- 在 backend 目录运行 `python -m unittest test_api test_neon`。可选设置 `TEST_NEON_DATABASE_URL` 指向已执行 schema.sql 的独立测试库，以运行实际的会话读写和账号隔离测试。不要使用生产库。
