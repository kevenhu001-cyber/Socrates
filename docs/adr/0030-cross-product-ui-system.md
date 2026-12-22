# ADR 0030 — 建立产品自有的跨端 UI 系统，而不是继续追逐第三方像素 parity

- 状态：Accepted
- 日期：2026-12-22
- 决策者：项目所有者（基于同日 Claude 移动端参考图与“建立自己的 UI 规范体系”要求）
- 关联：0020、0023、0027；[`../design/README.md`](../design/README.md)；[`../design/2026-12-22-design-debt-reset.md`](../design/2026-12-22-design-debt-reset.md)

## 背景

Socrates 已经有不少正确的局部基础：Web 端有根级 `DESIGN.md`、语义 CSS 变量、组件归属表和可访问性守卫；Android 端有 Compose token 对象、紧凑 composer、分组设置和大量移动端交互修正。2026-12-22 的 design-debt reset 也已明确：第三方测量值和 ChatGPT parity 不再拥有设计权威。

但跨端系统仍然分裂：

1. Web 生产端使用 `frontend-next` 的 `--sc-*` token；Android 使用 `SocratesDesign`；`packages/theme` 历史上曾呈现为共享单一来源，却没有被生产 Web shell 消费。
2. Android 深色页面仍使用纯黑，而 Web 已改为柔和石墨。
3. Web mobile composer 的静止形态比 Android 更高、更重；两端对“安静的首屏”没有共同语义。
4. 历史文档和注释仍大量引用 ChatGPT/其他产品作为参照，容易把过期测量值重新误读为合同。
5. 项目所有者提供的 Claude 移动端截图展示了一套清晰、克制、优雅的移动端界面，但直接复制 Claude 会再次落入第三方 parity 的旧问题。

## 备选方案

### A. 复制 Claude 移动端视觉

按截图复刻颜色、圆角、气泡、底部导航和设置布局。短期能得到精致表面，但会把 Socrates 再次绑定到第三方界面，也无法自然容纳学习、记忆、知识地图、复习和产品自有导航。

### B. 建立产品自有的跨端语义系统

从 Claude、Apple HIG、Material token 架构和渐进披露研究中提炼原则，但把颜色、组件和信息架构定义为 Socrates 自己的语义：学习内容优先、安静材质、渐进披露、平台原生、跨端角色一致。先写权威文档，再按风险分阶段迁移实现。

### C. 维持平台各自演进

不改权威结构，让 Web 与 Android 分别优化。代价是同一语义会持续漂移，后续每个功能都要重复做设计决策，并继续积累不可比较的 token 与组件。

## 决策

选择 **B：建立产品自有的跨端语义系统**。

具体决定：

1. `docs/design/README.md` 成为跨端 UI 系统宪章；根级 `DESIGN.md` 继续作为 Web 生产端实施契约。
2. Claude 截图只作为证据，不作为像素或组件权威；详细拆解保存在 `docs/design/claude-mobile-reference.md`，并明确“学什么 / 不学什么”。
3. 跨端一致性以**角色、优先级、状态、行为**为准，不以第三方像素或两端同像素为准。
4. Socrates 的视觉北极星是“一张安静的自习桌”：学习内容在中心，工具在手边，系统 chrome 中性低音量。
5. 在近期不新建第四套 token 真源；先统一语义和治理，再决定 `packages/theme` / `packages/ui` 是退役还是变成真正的跨端生成源。
6. 后续实施优先顺序为：Android 深色材质对齐 → Web mobile composer 紧凑化 → Library/Artifacts 渐进披露 → token/component 治理。

## 影响

- 代码：本 ADR 本身不要求立即迁移代码；后续视觉 PR 会触及 `frontend-next/app/theme.css`、`chat.module.css`、`apps/socrates-android/.../SocratesControls.kt`、`SocratesTheme.kt`、`SocratesApp.kt` 与 Library/Artifacts 相关界面。
- 数据：无 schema 或向后兼容影响。
- 部署：文档变更无部署风险；后续视觉变更必须按平台验证响应式、键盘、安全区、reduced motion、forced colors 和真实 CJK 文本。
- 文档：`DESIGN.md`、`apps/socrates-android/docs/mobile-reference.md` 与 ADR 索引需要指向新权威。

## 可逆性

- 回滚成本：低。本文档阶段只改变设计权威，不改变运行时行为。
- 回滚步骤：还原本 ADR 与 `docs/design/` 文档即可；若后续实现已开始，按 Phase 单独回滚，不需要一次性逆转全部视觉迁移。

## 相关链接

- [`../design/README.md`](../design/README.md)
- [`../design/claude-mobile-reference.md`](../design/claude-mobile-reference.md)
- [`../design/2026-12-22-design-debt-reset.md`](../design/2026-12-22-design-debt-reset.md)
- [`../../DESIGN.md`](../../DESIGN.md)
- [`../../PRODUCT.md`](../../PRODUCT.md)
