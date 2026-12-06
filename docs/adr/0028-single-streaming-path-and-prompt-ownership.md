# ADR 0028 — 一项能力只有一条流式通路，提示词只有一处作者

- 状态：Accepted
- 日期：2026-12-06
- 决策者：项目所有者（"可以进行大胆的重构和优化"授权）
- 关联：0015（后端测试 `.js` + `tsx`）、0017（执行领取）、0019（服务依赖边界）、0022（页面生命周期收敛）

## 背景

2026-12 的架构复核发现同一个"答案"有三条生成通路，同一个"流"有六处手写的 SSE 头：

- `routes/chat/pipeline/` 是完整通路（工具循环、上下文预算、durable turn 恢复）。
- `PATCH /api/messages/:id` 的 `regenerate:true` 分支是第二条通路：它自己 `writeHead`、自己 keepalive、自己持久化，**不接工具循环、不做上下文压缩**，并且把 `messages.content`（已 sanitize 的 HTML）当作历史回灌给模型，而不是 `rawText`。Web 与 Android 客户端都已改走"PATCH 只改内容 + 重放一次 chat turn"，这条分支没有第一方调用者，却仍然在 OpenAPI 里被描述成正式能力。
- `services/core/researchPipeline.ts` 是第二个 agent 运行时，两段提示词以字符串字面量写在流水线模块里，绕过了 `prompts/*.md` 的热重载、`check-prompt-dashes` 与审阅入口。

SSE 头漂移的具体证据：`chat/prepare/sse.ts` 与 `chat/pipeline/streamSetup.ts` 各写了一遍"提交头 + 32 KB prime + keepalive"，`providers/minimaxProxy.ts` 再写一遍，`workspace/execution.ts` 一遍，`knowledge/nlweb.ts` 又一套（`Cache-Control` 只有 `no-cache, no-store`，没有 `Pragma`/`Expires`）。同一份契约五处实现，两次修复只落在一处。

## 备选方案

### A. 就地修补
保留 `regenerate` 分支，只把 `content` 换成 `rawText` 并补上压缩。风险：仍然是第二套 SSE 生命周期与第二个预算实现，工具能力继续缺失；下游继续能对"重生成不走工具"提出合理期待。

### B. 抽公共 SDK 给三条通路共用
为流式答案抽一个跨路由的 runtime（含工具、预算、恢复）。收益真实，但要改动 chat 流水线的核心，验证成本远超本轮；且 `regenerate` 分支本身没有调用者，为其做抽象是把死代码升格为架构。

### C. 删除重复通路 + 单一 opener（本轮）
删掉没有调用者的第二条答案通路，把 SSE 打开动作收进 `lib/sse.ts`，把 research 的两段提示词收进 `prompts/research.md`。风险：协议层面移除一个字段（`regenerate`），外部调用者会收到 `{ ok: true }` 而不是 SSE 流。

## 决策

选择 `C`。

1. **一条答案通路。** `PATCH /api/messages/:id` 只持久化编辑与回退（`discardFollowing` 仍按全角色删除后续行）。重生成由客户端重放一次 `POST /api/chat/stream`，因此工具循环、上下文预算、durable turn 恢复无条件生效。`regenerate` 字段从路由、限流分支、重复的 Beagle 配额检查和 OpenAPI 中删除。
2. **一个 SSE opener。** `lib/sse.ts` 导出 `SSE_PRIME` 与 `openSseStream(res, { app, prime, headersAlreadyWritten })`，统一头集合（`no-cache, no-store, must-revalidate` + `Pragma` + `Expires` + `Connection` + `X-Accel-Buffering`）、可选 32 KB prime、连接计数与 keepalive。`writeSsePrime` 与 `startSseStream` 退化为对它的委托；minimax 代理、`/api/executions/:id/stream`、`/api/nlweb/stream`、`/api/chat-turns/:id/events`、`/api/research-jobs/:id/events` 全部改为调用它。连接计数由 opener 自己配对（`close` 时减一，按 response 幂等），路由不再手写 `+1/-1`，因此任何终止路径都不会漏减。keepalive 默认值从"谁都不用"的 15 s 改为各路由实际使用的 10 s；重放型流用 `prime:false`，避免每次重连先写 32 KB。
3. **提示词只有一处作者。** `prompts/research.md` 用 `## plan` / `## synthesize` 两节承载研究流水线指令，`lib/prompts.ts` 新增 `splitTitledSections`（`learning-modes.md` 的分节解析改为复用它）与 `getResearchPrompt`。流水线在开工前一次性取齐两段指令，缺文件则以 `research_prompt_unavailable` 失败，而不是无指令硬跑。两处 `maxTokens` 字面量改为具名常量。
4. **删掉没有生产者的审批状态。** `awaiting_approval` 曾出现在 `CHAT_TURN_STATUSES`、turn schema 注释、`tool_result` 的错误豁免和定时任务标签里，但没有任何代码写入这个状态，也没有审批帧或审批端点；定时任务的等待走的是 `paused`。一个不会被写入、却被读取方特殊处理的状态，会让下一个功能误以为审批已经存在。本轮把它从 turn 词汇表、`isError` 豁免和定时任务标签中删除；将来做审批时从显式设计开始，而不是继承半成品。

## 影响

- 代码：`routes/sessions/messages.ts` 406 → 231 行；`lib/sse.ts` 成为唯一 SSE 入口；`routes/chat/prepare/sse.ts`、`chat/pipeline/streamSetup.ts`、`providers/minimaxProxy.ts`、`workspace/execution.ts`、`knowledge/nlweb.ts`、`chat/chatTurns.ts`、`workspace/researchJobs.ts` 改为委托；新增 `prompts/research.md`。
- 数据：无 schema 变更，无迁移。`chat_turns.status` 是文本列，删除 `awaiting_approval` 只收窄写入词汇；该状态从未被写入，因此没有存量行需要清洗。
- 部署：`prompts/research.md` 必须随 `prompts/` 一起分发（与 `beagle.md` 等同一解析路径）。缺失时研究任务失败并给出代码，不影响聊天。
- 文档：`AGENTS.md` 的 `prompts/` 归属、`docs/architecture/mental-model.md` 第二节、`docs/api/openapi.yaml`（并重新生成 `site/openapi.json`）同步。
- 客户端：Web 与 Android 的行为不变（两者本来就不用 `regenerate:true`）。第三方调用者需要改为"先 PATCH 再 POST /api/chat/stream"。

## 可逆性

- 回滚成本：低。全部改动在一个提交内，无数据迁移。
- 回滚步骤：`git revert <commit>`；`site/openapi.json` 需再跑一次 `node scripts/generate-site-openapi.mjs` 以与回滚后的 yaml 对齐。

## 相关链接

- `docs/architecture/mental-model.md` 第 2 节
- `server/src/lib/sse.ts`
- `server/src/lib/prompts.ts`
- `prompts/research.md`
