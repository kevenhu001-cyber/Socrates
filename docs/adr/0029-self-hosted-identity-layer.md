# ADR 0029 — 自研身份层：弃用 Clerk，登录仅限官方部署

- 状态：Accepted
- 日期：2026-12-19
- 决策者：项目所有者（"把这些处理一下，重新设计。不允许自建部署登录" + "不使用 clerk 可以吗"）
- 关联：0021（Android 客户端）、`docs/architecture/clerk-migration.md`（本 ADR 将其标记为 Superseded）

## 背景

2026-12 的认证复核发现系统实际并行运行五套身份机制：邮箱密码、邮箱验证码、GitHub OAuth、Clerk 桥接（opt-in pilot）、自建 OAuth 2.0 授权服务器（面向第三方 agent）。在此之上存在一组结构性问题：

- **凭证明文落库**：`auth_sessions`、`verification_tokens`、`pending_registrations` 全部明文存储。数据库泄露即等于会话与重置令牌全部可重放。
- **身份关联缺失**：没有 provider 身份表。GitHub 登录仅按 email 匹配建号，不存 github uid；Clerk 只有 `users.clerk_user_id` 单列。任何新增社交登录都会让"按 email 猜关联"的逻辑继续变脏。
- **浏览器会话原始形态**：30 天固定 `sid`，无刷新、无轮换、无会话管理界面；移动端的 `ma.*`/`mr.*` 旋转模型没有复用到浏览器。
- **安全件缺口**：无 MFA、无 passkey、无 bot 防护（Turnstile）、无泄露密码检查（HIBP）；`sendCode` 不清理同用户旧验证码；`GET /auth/verify` 以 GET 副作用建号发会话且把 `sid` 放进响应体。
- **Clerk 处于中间态**：`clerk-migration.md` 自述 pilot 期 sid 仅 1 小时、撤销有滞后，上生产前还有一整套迁移验证未完成。继续走这条路意味着永久双轨制 + 外部厂商依赖 + per-MAU 成本。
- **自建部署可登录**：Android 支持自定义 `baseUrl`，服务端 auth 路由对任意 Host 签发会话。产品决定：登录只属于官方部署。

## 备选方案

### A. 完成 Clerk 迁移（原路线）

托管 IdP 免费获得 passkey/MFA/bot 防护/异常检测。风险：厂商锁定与成本；`clerk-migration.md` 自述的 pilot 限制需要 webhook 或逐请求 JWT 校验才能收口；自建部署仍需保留整套旧认证兜底，双轨制永久化；Android 自定义服务器无法使用 Clerk，旧 API 仍无法删除。

### B. 自研身份层（本决策）

复用现有 GitHub OAuth 骨架扩展 Google；新增 `user_identities` / `webauthn_credentials` / `user_totp` 表；长效凭证哈希落库；identifier-first 登录；Turnstile + HIBP；浏览器 refresh 旋转 + 会话管理页；服务端按 Host allowlist 禁止非官方部署签发登录态。骨架（OAuth state/PKCE、bcrypt、锁定、限流、CSRF、审计）全部已有，工作量集中在新增表与新端点，无外部依赖、契约完全自控。

### C. 维持现状 + 局部补丁

只修 token 哈希与 `sendCode` 卫生。不解决身份关联、会话管理、社交登录缺口与部署边界，等于放弃本次重构目标。

## 决策

选择 **B**。分解为以下可独立落地的块：

1. **身份层**：新增 `user_identities(provider, provider_uid, email, verified_at)` 统一关联 GitHub/Google/未来 provider；`users.clerk_user_id` 数据迁移进该表后保留为遗留列。密码与邮箱验证码视为第一方凭证，不入 identities 表。
2. **社交登录**：GitHub（已有）+ Google（新增），均为自实现 authorization-code flow（Google 用 OIDC `openid email profile` + userinfo）。`GOOGLE_CLIENT_ID/SECRET/CALLBACK_URL` 未配置时按钮不渲染（与 GitHub 的 `github_not_configured` 同模式）。
3. **凭证存储**：`auth_sessions` 中长效凭证（sid、ma.*、mr.*、浏览器 refresh）一律存 `SHA-256(token)`；`nh.`/`mw.`/`mo.` 一次性能力票（≤5 分钟、单次使用）与 `verification_tokens`/`pending_registrations` 的迁移期明文行继续双读兼容，新写入同样存哈希。`auth_sessions` 增加 `id`、`kind`、`pair_id`、`user_agent`、`ip`、`last_seen_at`、`family_id`、`consumed_at` 列支撑会话管理与 refresh 族吊销。
4. **浏览器会话**：`sid` 缩短为短期 access（7 天），新增 `socrates_rt` refresh cookie（HttpOnly、Path=`/api/auth`、90 天、每次使用旋转、重用即吊销整个 family）。`POST /auth/refresh` 为唯一续期入口；`GET /auth/sessions` + `DELETE /auth/sessions[/:id]` 提供会话管理。
5. **登录 UX**：identifier-first。`POST /auth/methods {email}` 返回该邮箱可用方式（password/code/github/google/passkey），前端按结果渲染；未知邮箱只提供社交注册与密码注册入口。该接口按 authLimiter 限流；方法列表本身即账号存在性信号，与 Slack/Notion 等商业产品一致，属可接受的枚举面。
6. **安全件**：`TURNSTILE_SECRET_KEY`/`VITE_TURNSTILE_SITE_KEY` 配置后在 register/send-code/login-with-code/forgot-password 强制 Turnstile（浏览器端点；移动端专用端点 `/auth/mobile/send-code`、`/auth/mobile/register` 为例外——原生客户端无法渲染 Turnstile 小组件且无官方 Android SDK，WebView 承载会破坏认证安全边界，故以按邮箱 3 次/小时叠加 IP 20 次/15 分钟的双层限流替代人机校验，达到同等防批量滥发效果）；注册/改密/重置走 HIBP k-匿名 range API（失败放行并告警）；TOTP MFA（密钥 AES-GCM 落库、time-step 重放防护、10 个一次性恢复码）+ passkey（`@simplewebauthn` 系）。
7. **部署边界**：`/api/auth` 与 `/api/oauth` 路由增加 Host allowlist 中间件——仅 `app.topodrive.top`、`socrates.topodrive.top`、`topodrive.top`、`www.topodrive.top`、localhost 开发域及 `AUTH_ALLOWED_HOSTS` env 内的 Host 可访问；其余一律 404。`/api/mobile/bootstrap` 保持公开（无秘密的契约探测）。Android 移除自定义 `baseUrl`，只连接官方后端。
8. **Clerk 下线**：删除 `ClerkBridge.tsx`、`services/core/clerkAuth.ts`、`POST /auth/clerk/session`、`@clerk/backend` 依赖与 `CLERK_*`/`VITE_CLERK_PUBLISHABLE_KEY` env；`docs/architecture/clerk-migration.md` 标记 Superseded。`users.clerk_user_id` 列保留（已有数据），其值在迁移中写入 `user_identities(provider='clerk')`。

## 影响

- **代码**：`server/src/routes/auth/*`、`services/core/auth.ts`（拆分）、`middleware/auth.ts`、`app.ts`；`frontend-next/app/features/auth/*`、settings 会话管理、`lib/api.ts` 401→refresh 重试；`apps/socrates-android` 移除 baseUrl 自定义与相关登录路径；`site/account.html`；`docs/api/openapi.yaml`、`packages/contracts`。
- **数据**：0051 起新增迁移（只加不删）：`user_identities`、`webauthn_credentials`、`user_totp`、`auth_sessions` 新列、`users` 不动。token 哈希采用懒升级——读路径双读（先哈希后明文），命中明文行时回写哈希；不做全量回填，避免长事务。
- **部署**：迁移先行于代码；`GOOGLE_*`、`TURNSTILE_*`、`AUTH_ALLOWED_HOSTS` 均为可选 env，未配置时对应能力隐藏/放行，不阻塞发布。
- **文档**：`clerk-migration.md` → Superseded；`docs/api/openapi.yaml` 增加新端点、标注 auth host 限制；`AGENTS.md`/`site/AGENTS.md` 的认证段落同步；`frontend-next/AGENTS.md` 无结构性影响。

## 可逆性

- 回滚成本：**中**。schema 只加不删，新旧 token 双读使新旧凭证并存；Clerk 代码删除可从 git 恢复；AuthPage 重构是单文件级改动。
- 回滚步骤：revert 合并 PR；已写入哈希的会话在回滚后不可读——因此回滚预案是"先部署兼容读版本再回退"，或接受已登录用户重新登录（影响面：全部 web 会话，移动 token 不受影响因 mr.* 同样双读）。

## 相关链接

- `docs/architecture/clerk-migration.md` — Superseded by 本 ADR
- `docs/api/openapi.yaml` — 需同步新端点
- `apps/socrates-android/docs/browser-login-deployment.md` — handoff 部署约束需随 Android 去自建更新
- `server/src/services/core/auth.ts`、`server/src/middleware/auth.ts` — 本 ADR 的主要改动面
