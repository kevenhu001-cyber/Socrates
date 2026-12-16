# 双栈债务台账

> 这是**唯一**的债务台账。任何"清理完成 / 收敛完成 / 债务清零"的汇报，都必须引用这里的数字和复核命令；没有数字的"完成"不算结论。
>
> 数字以脚本输出为准。下表是 2026-12-05 的快照，刷新方式见每一节。
>
> **原有双栈指标范围：已删除的 legacy `frontend/` 树。** 2026-12-08 起生产源为 `frontend-next/`，其质量门禁是自身 `package.json` 的 typecheck/lint/test/build/e2e 与 CI 的 `frontend-next` lane。legacy 数字只保留为历史台账；不要用它们替代下方对 `frontend-next/` 的核查。

## 生产前端 UI 设计债务（frontend-next）

此表单独跟踪 [DESIGN.md](../../DESIGN.md) 的设计守卫，不能与下方 legacy 双栈指标相加。
以 #353 已合并的 282 处为起点；前一轮通过同值 token、语义颜色与共享图标收口。
legacy 退役轮进一步把聊天气泡、编辑器、菜单和入口的孤立圆角归并到现有语义
radius 角色；这会按设计契约消除 24/26px 等局部偏离，而不是提高基线。mask
渐变只使用 alpha 通道，半透明停点改用 black 的 color-mix，不改变呈现颜色。

| 守卫规则 | 初始 | 当前 / 新基线 | 消解 |
|---|---:|---:|---:|
| icon-provenance | 5 | 0 | 5 |
| literal-color | 100 | 8 | 92 |
| literal-font-size | 259 | 2 | 257 |
| literal-font-weight | 61 | 0 | 61 |
| literal-motion | 35 | 3 | 32 |
| literal-radius | 142 | 2 | 140 |
| 合计 | 602 | 15 | 587 |

复核：`cd frontend-next && npm run lint:design`。用
`node scripts/check-design.mjs --print-baseline` 对照 `design/design-debt.baseline.json`；
CI 对照 PR base SHA，既禁止新增违规也禁止扩大基线。

剩余项不等于 77 个视觉缺陷：图片查看器固定深色、文档演示/封面/品牌标识的色彩，
媒体相关几何、自适应与 rem 圆角保留原设计。非统一圆角中仍有普通 UI 变体，
后续应先评估组件用途与视觉效果，再合并语义角色；不得机械地将所有值移入主题。
本轮新守卫：literal-font-size / literal-font-weight 只标记裸 px/rem 字面量与三位数字
字重；calc()/clamp() 等函数式流体式尺寸视为几何而非字阶，不纳入消解。
`app/features/library/studio/**` 的文档纸面、封面与演示舞台使用固定媒体角色，
不随明暗翻转；本轮只把演示舞台的固定色收进 `app/theme.css` 的
`--sc-presenter-*`（舞台、墨色、控件、分隔线、弱化墨色），工作室 UI 铬件
（页脚、控件行、缩略图元信息、计数、AI 提示）改用 `--sc-font-size-xs`
字阶，选择手柄与色板圆点改用派生的紧凑圆角与 `--sc-radius-circle`。
剩余非工作室残留为 1.625rem/1.75rem/2px 等距最近字阶超过约 1px 的显示尺寸，后续单独评估。
既有规则只随实际减少而下调（literal-color 24→19、literal-font-size 34→27、
literal-font-weight 3→2），未为提高基线消解任何一条。
2026-12-16 复核：`npm run lint:design` 与 `--print-baseline` 当前合计 15；本轮
在上一轮 77 的基础上继续收敛：新增 JSX 内联 `style` 字面量守卫规则（初始零
债务），将灯箱固定色收进 `--sc-media-viewer-*`、连接器近白衬底收进
`--sc-mark-tile`、缩略图阴影收进 `--sc-shadow-thumbnail`，把文档预览、目录、
插件、工作台搜索、工作室、查看器与灯箱的语义圆角/字阶统一到既有角色，并
删除 `semantic.tsx` 全部内联字面量；基线按实际减少逐项下调 77→15，未增加
例外或提高基线。剩余 15 处均为已登记例外：资料库封面与马赛克艺术色 8、
ChecklistEditor 22px 显示字阶 1、library 预览占位 2px 字号 1、启动恢复与
减少动态效果时间字面量 3、连接器标记 22% 圆角 1、行内查找标记 2px 圆角 1。
编辑器上下文 chips（LearningModeChip、directive/connector chips）仍用 Mantine
Button，随 chip 重设计一并迁移到 SDK 按钮。
三个时间字面量是启动恢复的 12s 延迟及减少动态效果下的 0.01ms 非零时长，
属于功能与无障碍边界，不应替换为正常交互动画 token。
本轮未通过增加例外、修改守卫口径或提高基线消解债务。

## Legacy Vite tree retirement（当前机器口径）

旧 `frontend/` 树本身已经退役。它不再是部署回退源，也不再拥有 CI lane、单元测试、
浏览器测试、守卫基线或依赖安装项。机器复核：

```bash
git ls-files 'frontend/**' | wc -l   # 必须为 0
test ! -d frontend                   # 工作区不得再存在该树
```

本节数字是当前退役口径；下文“legacy 双栈 / CSS 债务 / 已归零守卫”是删除前的
历史台账，用于解释迁移过程，不再描述可执行的本仓库守卫。legacy 深度浏览器层
断言漂移随整树删除而关闭：它不是逐题修复完成，而是该回退树及其测试面整体退役。

## 为什么需要这个文件

在 2026-12-01 之前，这个仓库同时存在两套互不覆盖的判据：

- **守卫基线**：`check-button-primitive`、`check-shadcn-adoption`、`check-state-ownership`、`check-react-globals`、`check-z-index`、`check-font-weight`、`check-orphans` 全部为 0，支持"已经清理完了"。
- **结构扫描（2026-12-01 起点）**：`src/legacy/` 当时有 81 个模块、被 192 个第一方文件 import 333 次，`src/legacy/` 之外还有 148 处 `getElementById` 调用和 2 处 HTML 写入，支持"还剩很多"。

两份报告都不算错，因为它们回答的不是同一个问题。结果就是每轮 AI 都能选到支持自己结论的那个指标，用户拿到的"完成"无法复核。这个文件把双栈本身变成一个**可执行、只能下降**的数字。

## 一、双栈（机器守卫：`check-dual-stack`）

```bash
node frontend/scripts/check-dual-stack.mjs            # 门禁，超基线即失败
node frontend/scripts/check-dual-stack.mjs --report   # 刷新本表
node frontend/scripts/check-dual-stack.mjs --update   # 收紧基线（只能降）
```

| 指标 | 当前 | 基线 | 归零还差 |
|---|---:|---:|---:|
| `src/legacy/` 下的模块数 | 0 | 0 | 0 |
| import `src/legacy/` 的第一方文件数 | 0 | 0 | 0 |
| 指向 `src/legacy/` 的 import 边数 | 0 | 0 | 0 |
| `src/legacy/` 之外的 `getElementById` 调用 | 0 | 0 | 0 |
| `src/legacy/` 之外的 `innerHTML` / `insertAdjacentHTML` 写入 | 0 | 0 | 0 |

口径：DOM 指标由 TypeScript AST 统计**调用/赋值节点**，注释和字符串里的同名文本不计。旧文档里"282 处 / 97 文件"是 `rg` 的原始文本抽样，包含注释与宿主查找，和这里的数字不是一回事，不要混用。

**两个口径不要互相折算**：`domLookups` / `domHtmlWrites` 只统计 `src/legacy/` **之外**。删掉一个 legacy 模块会降低 `legacyFiles` / `legacyImports`，但不会降低 `domLookups`；反过来，把 React 里的 DOM 写入搬进 `src/legacy/` 会让 DOM 指标"变好"而债务变重。所以五项要一起看，单看一项都会得出错误结论。

**写入与查找分开排名**。`--report` 输出两张表，不要把它们相加——2026-12-01 之前的报告把两者按文件求和后贴上"DOM 写入最集中"的标题，导致 `templateSlash.ts` 被当成"10 处写入"，实际是 1 处写入 + 9 处查找。按错误的排名施工会挑错文件。

### 边界标记（`dom-html: <kind>` / `dom-lookup: host-owner`）

有些写入不是债务，而且**永远不可能归零**。把它们算进基线，会让"归零"这个目标无法达成——于是每轮 AI 又能各自选一个数字。三类边界：

| kind | 含义 |
|---|---|
| `vendor` | 写入的 HTML 由第三方渲染器产生：KaTeX 的 HTML 字符串、Mermaid 的完整 `<svg>`、mammoth 转出的 docx HTML、扩展提供的 SVG 图标、沙箱 iframe 经 `postMessage` 回传的 HTML |
| `parse` | 值只被解析进游离的 `<template>` / `document.implementation`，用于读文本或 diff，从不渲染到活动节点 |
| `contenteditable` | React 无法拥有 `contentEditable` 子树，粘贴内容的规范化只能替换编辑器自己的 DOM |
| `renderer` | 命令式绘图引擎输出文档字符串：语义图 / 结构图的 SVG，以及单元格里已含 KaTeX 标记的数据表 |

写法：标记放在写入行或上一行，必须带理由。

```ts
// dom-html: vendor — KaTeX returns an HTML string; there is no React tree to build
content.innerHTML = html;
```

标记本身也受检：没有理由直接失败，挂在不含写入的行上也失败，所以它不会腐烂成注释垃圾。目前写入边界 18 处（`vendor` 10、`parse` 4、`renderer` 3、`contenteditable` 1），`--report` 逐条列出。

查找也有同一条边界：DOM 应用至少需要一处把 id 解析成元素。React 挂载注册表、静态壳层与 `auth/` 的测试根系统一向 `ui/shellHosts.ts` 的 `shellHost()` 取宿主；该解析器唯一的一行 `target.getElementById(id)` 带 `// dom-lookup: host-owner — …`，计入边界而非债务（`--report` 单列）。其余模块只能调用 `shellHost()`，新增散落查找仍会让指标上涨。

第一方代码已没有 `innerHTML` / `insertAdjacentHTML` 写入，也没有分散的 `getElementById` 调用（2026-12-01）。`--report` 仍会单列全部边界站点。

### 已完成的收口

| 日期 | 范围 | 指标变化 |
|---|---|---|
| 2026-12-05 | **流式播放与终态单路径**：正文、思考增量合并写入，删除工具间歇销毁/复活播放器与 Web 播放器废弃 drain/flush 路径；完成/失败/停止统一关闭播放；拒绝旧消息增量重抢流式状态 | 五项双栈指标仍为 0；orphan 0/0；由定向播放器与运行时快照用例验证 |
| 2026-12-05 | **公共工具活动呈现单路径**：删除未被 UI 消费的技术详情与聚合 view，工具单项/分组共享 trigger；真实来源先按网站去重再限制数量；只动画最新运行项，保留全部执行状态；清理旧来源列表与重复按钮 CSS | 五项双栈指标仍为 0；orphan 0/0；CSS important 22、ID 58、keyframes 42 其余 0；93 个 data attribute 有生产者 |
| 2026-12-05 | **聊天工具运行时单路径**：删除未启用的执行 SSE 分支、无生产调用者的独立分享 turn renderer 及其 boot 注册；工具位置由首次观察事件写入，删除 finish-time offset ledger；迟到帧不得修改终态 | 两个退役模块删除；五项双栈债务、orphan、state-ownership、chat-layering 仍为 0 |
| 2026-12-05 | **设置与聊天配置归属收敛**：删除两套 UI bridge、仅转发的 barrel 与设置组包装层；移除只控制展开而不改变实际模型的外部 API 开关；浮层直接读取 provider、推理与速度偏好所有者；工具批次校验与逐轮能力计划从流式循环独立 | 五项双栈债务仍为 0；orphan/state-ownership 仍为 0/0；93 个 data attribute 选择器均有生产者 |
| 2026-12-01 | **DOM 查找清零**：135 处 `getElementById` 统一改为 `ui/shellHosts.ts` 的 `shellHost()`（支持传入 Document / AuthRoot，按宿主缓存并复用已连接节点）；守卫新增 `dom-lookup: host-owner` 边界，唯一解析行标记后不计入基线 | `domLookups` 136 → 0（1 处 host-owner 边界） |
| 2026-12-01 | **CSS 债务清零**：`themes.css` 作为调色板与 shadcn 桥接所有者从 hex / shadcnVarReads 指标排除；其余 276 处 shadcn 读取迁移到 `--ui-*`（新增 `--ui-bg-muted`）；9 处字面字号改字阶 token；守卫修正叠加 ID 误报（逗号选择器独立判断、忽略属性选择器值里的 `#`） | `hexColor` 31 → 0，`shadcnVarReads` 346 → 0，`stackedId` 2 → 0，`literalFontSize` 9 → 0，`idSelector` 74 → 59 |
| 2026-12-01 | **删除 `src/legacy/`**：最后 21 个模块按领域归位——静态壳层宿主收进 `ui/shellHosts.ts`（单点 `getElementById`，替换 appShell/sidebar 的 9 处分散查找），转录宿主统一走 `ui/transcriptHost.ts`（新增 `transcriptShell` 供 React 认领前使用）；`greeting`、`keyboardLift`、`keyboardGeometry`、`scroll`、`scrollPill`、`sidebarChrome`、`sidebarResize`、`mainViewController`、`keyboardShortcuts`、`layoutStateMirror`、`modalA11y`、`detailSurface`、`artifactPreview`、`docPreview`、`cmdK`、`promptTemplates`、`share` 各自落到 `app/`、`composer/`、`chat/turn/`、`sidebar/`、`ui/`、`react/`、`cmdk/`、`prompts/`、`share/`；删除无引用的 `tokens.ts` 与只服务已不存在的 legacy 行的 KaTeX 重绘 | `legacyFiles` 21 → 0，`legacyImporters` 47 → 0，`legacyImports` 70 → 0，`domLookups` 144 → 136，`domHtmlWrites` 1 → 0 |
| 2026-12-01 | 31 个无计数 DOM 的模块整体上移：toast、confirm、dangerConfirms、liveRegion、linkFavicons、motion、viewTransitions、readAloud、assistantTurnRenderer → `ui/`；messageActions、scrollDecision、scrollCoordinator、keyboard/anchor、topicFocusAssist → `chat/`；profile、usage、confirmState、sidebarUserState → `state/`；sendGlyph、voiceInput、voiceInputAvailability → `composer/`；diagnostic*、mistakeBook → `tutor/`；actionButton → `app/`，cheatsheet → `native/`，storage → `util/` | `legacyFiles` 52 → 21，`legacyImporters` 74 → 47，`legacyImports` 149 → 70 |
| 2026-12-01 | `recentsView` 上移到 `session/`：移除只为已删除的 legacy innerHTML 路径服务的 `#recentsList` 挂载判断，改为始终发布会话列表状态（React 未挂载时发布是空操作）；分批移动遗留的测试导入一并修正，含 `msgListMount` → `ui/transcriptHost` 的既有漏改 | `legacyFiles` 53 → 52，`legacyImporters` 78 → 74，`legacyImports` 163 → 149 |
| 2026-12-01 | 运行时桥接与快照上移：`reactBridge` → `ui/chatRuntimePublisher.ts`，`chatRuntimeStore`、`chatRuntimeSnapshot` → `store/`，`messageSnapshot` → `chat/turn/`；`reactBridge` 的 DOM 仅 `window` 事件，不进入 `domLookups`；相关单测路径同步 | `legacyFiles` 57 → 53，`legacyImporters` 93 → 78，`legacyImports` 199 → 163 |
| 2026-12-01 | 10 个纯模型/状态模块上移：工具呈现簇（`toolActivity`、`toolPresentationModel`、`toolPresentationState`、`turnActivityModel`）→ `chat/toolPresentation/`；`usageModel`、`usageState`、`greetingState` → `state/`；`mistakeBookCommands`、`knowledgePanelCommands` → `tutor/`；`linkPreviews` → `util/` | `legacyFiles` 67 → 57，`legacyImporters` 111 → 93，`legacyImports` 226 → 199 |
| 2026-12-01 | 9 个无 DOM、无 React 的模型/状态模块从 `legacy/` 按领域归位：`sessionListState`、`recentsModel` → `session/`，`attachmentsState` → `attachments/`，`agentSteps` → `chat/toolRuntime/`，`faviconProxy` → `util/`，`cmdKState`、`shareState`、`promptTemplatesState`、`profileState` → `state/` | `legacyFiles` 76 → 67，`legacyImporters` 141 → 111，`legacyImports` 268 → 226 |
| 2026-12-01 | 图标几何与字符串渲染器（`interfaceIcons`、`openaiGlyphs`、`toolIcons` 及随附 license）从 `legacy/icons/` 移到中立层 `ui/icons/`：无 DOM、无 React，供 React 与非 React 代码共用，`legacy/icons/` 目录删除 | `legacyFiles` 79 → 76，`legacyImporters` 156 → 141，`legacyImports` 286 → 268 |
| 2026-12-01 | `Icon` 与 `iconRegistry` 是 React 组件/注册表（消费者全部在 `src/react/`），从 `legacy/` 移到 `react/icons/`；共享 glyph 几何 `legacy/icons/interfaceIcons` 留在原处供非 React 代码使用 | `legacyFiles` 81 → 79，`legacyImporters` 192 → 156，`legacyImports` 333 → 286 |
| 2026-12-01 | 斜杠命令面板的内容改为 React 渲染：`chat/templateSlash.ts` 只发布快照并持有 shell，删除 `renderSlashCommandPalette` 的 HTML 拼接与逐行 DOM 查询 | `domLookups` 148 → 144，`domHtmlWrites` 2 → 1 |
| 2026-12-01 | 可视化卡片的工具栏不再按 id 找自己的卡片：工具栏就挂在卡片里，卡片是它的祖先，改成 `closest('.viz')` 后不会误命中只读分享转录里的同 id 卡片 | `domLookups` 152 → 148 |
| 2026-12-01 | 清掉已退役的会话右键菜单残留（`#sessionContextMenu` 没有创建者，`ctx-menu-block` 只被移除和读取、从不添加）：删 `closeSessionContextMenu` 及其点击监听、`serverCache.ctxMenuSessionId`、`loadSession` 的死守卫、`sidebarChrome` 的三处死条件、`sidebar.css` 的死规则；同时标签面板改由模块持有自己创建的单例，不再在每个调用点重查 | `domLookups` 159 → 152 |
| 2026-12-01 | 侧面板不再反查自己的宿主：`ThoughtsPanel` / `SourcesPanel` 的宿主与遮罩改为 props，组件体内的 `getElementById` 由 12 处降到 6 处（剩下的是 `#appShell` 与建节点那一步） | `domLookups` 166 → 159 |
| 2026-12-01 | 附件接线改由 composer 宿主显式绑定 / 释放，删除 `socrates:composerready` 事件与 `DOMContentLoaded` 自动接线 | `domLookups` 192 → 182 |
| 2026-12-01 | 消息三态核实为已收敛：live 与 share 都由 React 渲染，`#msgList` 不再有 legacy 行写入者。删除 `legacy/messageListDom.ts`（并入 `resetTranscriptHost`），删除三处已死的非 React 行移除分支 | `legacyFiles` 83 → 82 |
| 2026-12-01 | 宿主归属从 `legacy/` 移到中立层 `ui/transcriptHost.ts`；读取方改为向 owner 要宿主（`transcriptHost()`），不再各自查 DOM | `legacyFiles` 82 → 81，`legacyImporters` 193 → 192，`legacyImports` 341 → 334，`domLookups` 182 → 166 |
| 2026-12-01 | 可视化卡片的壳与降级提示改为节点构造（`createVisualizationCard`、新增 `fallbackNotice`），数据表清空改用 `replaceChildren`；文档型写入（扩展 iframe、模型提供的 SVG、语义图 SVG、含 KaTeX 的数据表）标为 `vendor` / `renderer` | `domHtmlWrites` 11 → 2 |
| 2026-12-01 | 第一方模板改为节点构造：`pageLoader` 的加载骨架、`vizStubs` 的错误卡（新增 `vizErrorNode`，字符串版改为它的 `outerHTML`）、`vizMermaidQueue` 的降级 `<pre><code>`；`CanvasBlock` 的 seed 改走 `dangerouslySetInnerHTML`，不再用 layout effect 写 DOM | `domHtmlWrites` 23 → 12 |
| 2026-12-01 | 边界标记扩展到三类（`vendor` / `parse` / `contenteditable`），13 处逐条带理由 | `domHtmlWrites` 12 → 11 |
| 2026-12-01 | 守卫区分「第一方写入」与「供应商边界」：KaTeX / Mermaid / 沙箱 `postMessage` 回传的 HTML 带 `dom-html: vendor` 理由标记后不计入基线，`--report` 单独列出；无理由或悬空的标记直接失败 | `domHtmlWrites` 28 → 23（另有 5 处供应商边界） |
| 2026-12-01 | 工作区弹窗的四个区域改为自持状态的 React 视图：library 文件预览、项目 run 历史、arXiv 搜索、Zotero 搜索。`#libraryFilePreviewBody` / `#projectRunHistory` / `#arxivPapers` / `#zoteroItems` 四个交接 id 与 `loadLibraryFileContent`、`renderProjectRunHistory` 一起删除 | `domHtmlWrites` 38 → 28，`legacyImports` 334 → 333（不再需要 `renderActionButton`） |

## 二、CSS 债务（机器守卫，未归零）

```bash
npm --prefix frontend run lint:css-debt
cat frontend/scripts/css-debt.baseline.json
```

| 指标 | 当前 | 状态 |
|---|---:|---|
| `!important` | 22 | 有意保留：`prefers-reduced-motion` / `forced-colors` 覆盖与视图门控无法在不破坏可访问性的前提下移除 |
| 字面 hex 色 | 0 | 归零；`themes.css` 是调色板所有者，不计入 |
| 字面 `border-radius` | 0 | 已归零 |
| 叠加 ID 选择器 | 0 | 归零；守卫改为按逗号选择器独立判断，并忽略属性选择器值里的 `#` |
| ID 选择器总数 | 44 | 静态壳层宿主仍以 id 定位；首页问候的重复选择器已删除 |
| `@keyframes` 块 | 42 | 实时动效特性，不是可删除债务；未使用的仍直接失败 |
| 字面 `font-size` | 0 | 归零：10/15/20/22px 与 `14px × scale` 全部走字号 token |
| `shadcnVarReads` | 0 | 归零；`themes.css` 是 shadcn↔`--ui-*` 的桥接所有者，其余 270 处读取已迁移到 `--ui-*` |

2026-12-01：可迁移的 CSS 债务已清零；`!important` 22、ID 选择器 44、`@keyframes` 42 是经复核的有意保留，按第四节第 2 条记录。基线已按 2026-12-05 的实际计数收紧（`idSelector` 59 → 44、`keyframes` 45 → 42），此后任一指标上涨即失败。

## 三、已归零的守卫

这些不是"待办"，是**回归防线**——保持 0，新增即失败：

| 守卫 | 冻结的内容 |
|---|---|
| `check-button-primitive` | `src/react/**` 里裸 JSX `<button>` |
| `check-shadcn-adoption` | 未适配的控件、兼容控件、遗留 DOM/template 控件 |
| `check-state-ownership` | 字符串键 `stateStore.dispatch` 写入 |
| `check-react-globals` | React 直读 app 私有 `window.*` |
| `check-react-roots` | `ownedRoot.ts` 之外的 root 创建 |
| `check-z-index` | 字面 `z-index ≥ 10` |
| `check-font-weight` | 字面字重 |
| `check-orphans` | 无 inbound import 的模块 |
| `check-chat-layering` | `src/chat/**` 反向依赖 `src/react/**` |
| `check-forwarding-shims` | 只做 re-export 的转发文件 |
| `check-explicit-any` | 生产代码里的 `any` |
| `check-empty-catch` | 未埋点的空 catch |

## 四、什么才算"清理完成"

必须同时满足四条：

1. 第一节的五个指标**全部为 0**（`dom-html: <kind>` 标记的边界不计入，但每一处都必须有理由）；
2. 第二节各项归零，或在文件里逐条写明"有意保留"及理由；
3. 第三节的守卫保持 0；
4. `frontend/src/legacy/` 目录被删除。

2026-12-02 状态：四条全部满足。五个双栈指标全部为 0（写入边界 18 处、查找边界 1 处，均有理由）；可迁移的 CSS 债务为 0，`!important` 22 / ID 选择器 44 / `@keyframes` 42 已按第 2 条逐项记录为有意保留；第三节守卫保持 0；`frontend/src/legacy/` 已删除。

## 五、收敛顺序

1. **冻结（已生效）**：新代码不得 import `src/legacy/`，不得新增 `getElementById` / `innerHTML` 写入；守卫会失败。
2. ~~**附件**~~（已完成 2026-12-01）：`attachments/render.ts` 的接线改由 composer 宿主显式绑定和释放。
3. ~~**消息三态**~~（已完成 2026-12-01）：live 与 share 都由 React 渲染，`#msgList` 没有 legacy 行写入者。宿主归属已移到中立层 `ui/transcriptHost.ts`，16 个读取方改为向 owner 要宿主，不再各自查 DOM。
   宿主查找已集中：`ui/transcriptHost.ts` 拥有转录宿主（React 认领前后），`ui/shellHosts.ts` 拥有 app shell / sidebar / 静态视图；`main.ts` 只解析一次并把节点交给 owner。
4. ~~**分享只读**~~（已完成 2026-12-01）：`takeOverSharedMessageList` 保证「标记只读 → 释放聊天 root → 释放工具 turn 与可视化资源 → 清空并渲染」的顺序；`sharedHost` 已纳入 `transcriptHost()`，只读视图里的 KaTeX 重绘与代码复制仍走同一入口。
5. ~~**删除 `src/legacy/`**~~（已完成 2026-12-01）：`legacyImporters = 0` 后目录已删除；剩余 DOM 查找集中在 `ui/shellHosts.ts`、`ui/transcriptHost.ts` 与 React 挂载注册表等具名宿主上。

每完成一项：跑 `--update` 收紧基线 → 用 `--report` 刷新本表 → 在提交信息里写上指标的增减。

## 六、legacy 深度浏览器层断言漂移（2026-12-11 记录，已关闭）

**2026-12-15 关闭：** `frontend/` 树整体退役删除（commit `752c9cf4`），按下方偿还定义第二条
随树删除；断言漂移的测试面已不存在，不再单独追踪。以下为关闭前的记录。

`frontend/` 树的两个深度浏览器层（`test:smoke:mobile`、`test:e2e:required`）在 CI 降为顾问性
（`continue-on-error`），原因与边界见 `frontend/AGENTS.md` 的 CI lane 条目、根 `AGENTS.md` 的
workflows 条目与 `.github/workflows/ci.yml` 对应步骤注释。这不是"完成"，是一项**未偿还**的债务：

- 2026-12-10 CI run `48603854149`：`test:e2e:required` 层 **113 失败 / 948 通过**，`test:smoke:mobile`
  **1 失败 / 6 通过**。失败散布于 77+ 个测试，主体是过期断言（像素值、导航结构、可见性时序），
  源自该层被 bundle 上限红灯阻断数周期间落地的一批刻意 UI 变更（图标单轨迁移、密度与导航调整）。
- 漂移期间是否存在**真实功能退化**未逐题甄别——若回退树需要在生产启用，必须先抽检核心路径
  （登录、发送、渲染、附件）而不仅是恢复断言。
- 复核方式：CI `Frontend` job 的对应步骤仍会上传 playwright 报告；本地可跑
  `npm run test:e2e:required`（重，约 1.3h）与 `npm run test:smoke:mobile`。
- 偿还定义：两步骤在 main 上连续绿色后移除 `continue-on-error` 与本节；或回退树整体退役时随树删除。
