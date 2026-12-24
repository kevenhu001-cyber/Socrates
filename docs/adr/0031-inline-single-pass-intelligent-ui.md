# ADR 0031 — Intelligent UI 内联单遍生成：回答文本流即 UI 程序

- 状态：Accepted——四期全部落地（#506 内联单遍生成、#507 follow_up 动作桥、#509 视觉去框、第四期 eval corpus 与检索式 few-shot 库）
- 日期：2026-12-24
- 决策者：项目所有者
- 关联：0028（单一流式通路）、0030（跨端 UI 系统）、`docs/architecture/intelligent-ui.md`

## 背景

### 外部信号

OpenAI 在 2026 年公开了 ChatGPT Intelligent UI 的实现（[How we built Intelligent UI in ChatGPT](https://openai.com/index/how-we-built-intelligent-ui)）：模型以一种 MDX-like 混合格式输出回答——Markdown 散文与 JSX/组件语法交织在**同一条文本流**里，服务端边生成边编译为 JavaScript program，客户端 runtime/custom reconciler 流式挂载，组件在散文到达它们的位置时就地出现。关键架构特征是：**UI 不是工具调用的产物，UI 就是回答本身**。

### 内部现状盘点

对照审计（2026-12-24，基于 `44fbd27e5`）发现 Socrates 的零件比预期更接近这个架构，但缺最后一公里：

**已经存在：**

- `packages/core/src/intelligentUi.ts` 定义了 `socrates-ui`/`sui`/`openui` fence 词汇与 `splitIntelligentUiText`——把散文与内联 UI 块按字符偏移切分的纯函数。
- `frontend-next/app/features/chat/Markdown.tsx`（`SurfaceSyntax`）已经能把 assistant 文本里的 `socrates-ui`/`sui` fence 渲染为活 Surface——**但只在文本流结束后**（"partial model output never initializes a widget"），纯客户端解析，无服务端校验、无渐进编译、无 turn 事件、无状态连续性。
- `server/src/services/intelligentUiStream.ts` 是一个逐字符扫描的渐进编译器，支持未闭合 JSX/JS 自动闭合预览——目前只吃工具参数流。
- `server/src/services/turnEvents.ts` 的 `ui.begin` 事件已携带 `textOffset`，`frontend-next/app/features/chat/messages.ts` 已按 Markdown 块边界把 surface 拼接进正文（`toolPlacement`）。
- `runChatStreamPipeline.ts` 中 `emitter.content` 已经被包了一层 wrapper（逐 chunk 经过单一 choke point）——这是挂内联扫描器的天然位置。
- QuickJS 沙箱、OpenUI、状态绑定、`validateIntelligentUi` 全套校验管线。

**缺失的：**

1. **服务端从不扫描 assistant 正文里的 UI fence。** 模型即使写了 ```sui 块，也只是死文本，等流结束后由客户端侥幸渲染。没有校验、没有渐进预览、没有 durable turn 持久化、没有 Android 渲染、没有 photo 补全。
2. **生成架构是多跳工具循环**：模型写散文 → 决定调 `render_intelligent_ui` → 等工具结果 → 继续写散文。UI 只能插在工具调用点，且每次调用付出一整跳的网络/推理往返。ChatGPT 的单遍流里，控件、图表和文字在同一遍生成中交替流出。
3. **视觉层级**：surface 渲染为带边框的"工具产物卡片"，与正文排版割裂；ChatGPT 里 UI 是回答排版本身。
4. **宿主动作桥**：UI 内按钮只能本地交互或 prompt 回填，不能触发追问/工具调用/导航——不能"完成任务"。
5. **模型判断力的工程补偿**：无法 post-train 第三方模型，只能靠 prompt 示例库与 eval corpus 逼近。

### 为什么现在做

功能完整性分析（同日的架构对比报告）结论：Socrates 能在学习工作台场景形成差异化，但"文本、控件、动作和上下文的整体性弱于 ChatGPT"是最大的结构短板。这个短板不补，Intelligent UI 永远停留在"回答里嵌着几张卡片"而不是"回答本身是可交互的"。

## 备选方案

### A. 保持工具路径，只做视觉优化与 prompt 强化

成本最低。但不解决核心结构差距：多跳延迟、UI 位置受工具调用点约束、生成中途无法渐进预览正文内的 UI。ChatGPT 的体验优势主要来自单遍混合流，不在视觉边框。**等于不做。**

### B. 完全照搬 ChatGPT：废弃 `render_intelligent_ui` 工具，响应即程序

最纯粹的对齐。风险：

- Socrates 是多 Provider 架构（用户可自配 OpenAI 兼容端点），模型质量方差大。工具调用有 schema 约束与服务端纠错反馈环（`toolCorrectionMessage`、`toolCallSafety`），而自由文本 fence 完全没有这个安全网——弱模型会产出大量坏 fence。
- 工具路径承担着 fence 无法承担的职责：`image-gallery` 的 photo 服务端补全、`get_ui_contract` 按需查询、演示程序的服务端规范化。这些语义在纯文本流里没有对应物。
- 一次性切换的爆炸半径覆盖全部现存会话的回放渲染。

### C. 双通道融合：内联 fence 单遍生成 + 工具路径保留为显式能力（推荐）

模型被教导**默认**在散文里内联书写 ```` ```sui ```` 块（单遍混合流，对齐 ChatGPT 体验）；`render_intelligent_ui` 工具保留，用于需要服务端数据补全的场合与作为弱模型的降级路径。服务端在文本流上挂增量 fence 扫描器，复用现有渐进编译器与校验管线，把内联块升格为与工具路径完全同构的 `ui.begin`/`ui.add`/`ui.patch` turn 事件。

风险：双通道意味着模型要在两种表达方式间做选择——用明确的职责划分（内联=默认；工具=需要服务端数据的场合）和 prompt 示例控制，且两条路径在下游归一为同一 surface 契约，客户端与 Android 无感知。

### D. 不动

接受"UI 是工具产物"的定位。代价：与 ChatGPT 的体验差距随对方迭代继续拉大；Intelligent UI 的差异化叙事（教育场景的交互式讲解）始终受多跳延迟与卡片割裂感制约。

## 决策

选择 `C`，分四期实施。每期独立可回滚、独立可验收。

### 第一期：服务端内联扫描与单遍渐进渲染（核心）

1. **增量 fence 扫描器** `server/src/services/intelligentUiFenceScanner.ts`（新增）：挂在 `runChatStreamPipeline.ts` 现有的 `emitter.content` wrapper 内，对正文流做逐字符扫描。识别 ```` ```sui ```` / ```` ```socrates-ui ```` 开启后，该 fence 内的字符流喂给现有 `createIntelligentUiNodeStream()` 渐进编译器；fence 外的字符正常计入散文。必须正确处理 fence 嵌套歧义：模型在普通代码块里展示 sui 示例时不触发（四重反引号或缩进 fence 内的三反引号不识别）。
2. **事件归一**：fence 开启时按当前字符位置 publish `ui.begin { textOffset }`（与工具路径同构）；渐进编译产出 `ui.add`/`ui.patch`；fence 闭合时终态校验 `validateIntelligentUi`，surface 标记 committed。中途打断（用户停止/断流）时按工具路径相同语义 auto-close 并标记最终状态。校验失败：surface 标记 failed，客户端回退显示源码（与现状一致），**不向模型注入纠错反馈**（单遍生成中模型已经写过去了，纠错没有意义——这是与工具路径的本质差异，靠 prompt 质量与 eval 兜底）。
3. **文本存储语义不变**：`messages.content` 保留原始 fence 源码（引用、回放、fidelity 的需要）。客户端优先消费 server-parsed surface（按 `textOffset` 归位），fence 源码在 surface 成功时被 surface 替换渲染，失败时显示源码。Android 经由同一 turn 事件契约获得 surface——**这反而提升了 Android parity**（现状下 Android 看到的只是死 fence 文本）。
4. **photo 补全**：`image-gallery` 节点的 `photoQuery` 在内联路径同样触发服务端补图（复用 `onPhoto` 回调）。
5. **Prompt 改造**：新增 `prompts/intelligent-ui.md` 一节（经 `lib/prompts.ts` 加载，遵守 ADR 0028 单作者原则），教导内联组合：何时用 UI、最小节点词汇、状态绑定写法、散文与 UI 交替的节奏。工具描述同步收窄为"需要服务端数据的显式渲染"。

### 第二期：宿主动作桥（`ui.action`）

让 UI 能"完成任务"而不只是展示：

1. 按钮/控件声明 `action`：`{ kind: 'follow_up', text }`（发追问）、`{ kind: 'patch', ... }`（改自身 UI）、`{ kind: 'navigate', href }`、`{ kind: 'tool', name, input }`（受限白名单）。
2. 新 turn 事件类型 `ui.action`：客户端 dispatch，写回 durable turn 供回放。`follow_up` 直接发；`tool` 与任何有副作用的动作必须经用户确认（对齐 ADR 0028 删除半成品审批状态的教训——这次从显式设计开始）。
3. OpenUI 沙箱维持无网络原则不变；动作桥在宿主层（Surface renderer）实现，不进 QuickJS isolate。

### 第三期：视觉一体化

Surface 默认去除工具产物卡片 chrome（边框、头部、工具标签），融入正文排版节奏；保留 hover 时的来源指示与"查看定义"逃逸口。遵守 `DESIGN.md` 的 inline-first 原则，组件注册表同步。

### 第四期：Eval corpus 与判断力补偿

1. 建立生成 UI eval corpus：覆盖选错表面类型、坏 JSX、状态回退、XSS 注入尝试、无障碍、移动端窄屏、CJK 长文本。
2. 教育专用 few-shot 示例库（`server/src/services/intelligentUiExamples.ts` 扩展为检索式）：按场景检索 2-3 个高质量示例注入 prompt，逼近 ChatGPT post-training 的效果。
3. 指标：fence 一次通过率、surface committed 率、用户交互率（滑杆/按钮 engagement）。

**第四期落地说明**（实施时的范围裁决）：

- **Eval corpus** 落在 `server/test/intelligentUiCorpus.test.js`：17 个声明式对抗场景（坏 JSX、XSS 三类、状态回退三类、截断三类、CJK 长文本等）跑真实的 scanner→编译→校验管线，每次 CI 输出一次通过率与拒识率，两者必须 100%。选错表面类型、无障碍、窄屏属生成质量与前端渲染维度，分别依赖 live model 评估与既有 e2e 覆盖，不在确定性 corpus 内。
- **Few-shot 示例库**为独立模块 `server/src/services/intelligentUiInlineExamples.ts`（不改动修复查询用的 `intelligentUiExamples.ts`）：7 个场景化示例按关键词检索，缓存安全地经 recall 通道注入当前用户消息尾部（`prepare/request.ts`），系统 prompt 保持字节稳定。每个示例都过编译+校验门禁——示例库不能教模型连运行时自己都会拒绝的程序。实施中发现并固化的方言约束：slider 无 unit 属性（单位进 label/metric）、toggle 写作 checkbox、表达式必须用容器语法 `{expr}` 而非字符串、无 tab 布局。
- **指标**：fence 一次通过率与拒识率由 corpus 测试机器化检查；surface committed 率与滑杆/按钮交互率属线上遥测，本仓无分析管线，推迟到有埋点基础设施时再做。

### 明确不做

- 不废弃 `render_intelligent_ui` 工具（方案 B 的拒绝理由）。
- 不在 QuickJS isolate 内开放网络或宿主绑定（安全边界不变）。
- 不承诺达到 ChatGPT 的模型品味上限——那是 post-training 的产物，工程上只能用示例库逼近。

## 影响

- 代码：第一期核心在 `server/src/services/intelligentUiFenceScanner.ts`（新增）、`server/src/routes/chat/pipeline/runChatStreamPipeline.ts`（挂接）、`server/src/services/turnEvents.ts`（事件归一）、`frontend-next/app/features/chat/messages.ts`（server-parsed surface 优先）、`prompts/intelligent-ui.md`（新增）。`intelligentUiStream.ts`、`intelligentUiJsx.ts`、`validateIntelligentUi` 零改动复用。
- 数据：无 schema 变更。turn 事件词汇新增 fence 来源标记（`ui.begin` 增加 `origin: 'inline' | 'tool'`），对未知字段容忍是既有契约（Android 已按此实现）。第二期新增 `ui.action` 事件类型。
- 部署：无迁移。`prompts/intelligent-ui.md` 必须随 `prompts/` 分发。建议加 feature flag（`INTELLIGENT_UI_INLINE=1`）灰度。
- 文档：`docs/architecture/intelligent-ui.md`（架构主文档）、`docs/architecture/mental-model.md`、`docs/api/openapi.yaml`（turn 事件契约）同步。
- Android：消费既有 turn 事件契约即可获益，无需客户端发版；但 Android 的 surface 渲染 parity 缺口（复杂 artifacts）仍在，属独立工作流。

## 可逆性

- 回滚成本：低。每期独立 PR，无数据迁移。第一期有 feature flag，关闭即回到纯工具路径——客户端对 fence 的后备渲染（现状）天然存在。
- 回滚步骤：`git revert <commit>` 加环境变量关闭。

## 相关链接

- [How we built Intelligent UI in ChatGPT — OpenAI](https://openai.com/index/how-we-built-intelligent-ui)
- ADR 0028（单一流式通路，提示词单作者）
- ADR 0030（跨端 UI 系统）
- `docs/architecture/intelligent-ui.md`
- `server/src/services/intelligentUiStream.ts`（渐进编译器）
- `packages/core/src/intelligentUi.ts`（fence 词汇与切分）
- `frontend-next/app/features/chat/Markdown.tsx`（现有客户端 fence 渲染）
