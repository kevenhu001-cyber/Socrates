# Socrates Web 设计系统审计（2026-12-07）

> 基线：`origin/main` @ `af0fc385a`（含 #319「Document and test the Socrates Web design system」与已合并的 #251 ChatGPT 手机截图对齐）。
> 分支：`hark/design-system-1`。方向：**与 ChatGPT 的 UI 高度一致**（用户 2026-12-07 指示），Socrates 只在名称、标志、文案和 ChatGPT 没有的功能上保留自己的东西。
> 本文是带日期的快照，不代表之后的实时状态（见 [`docs/audits/README.md`](README.md)）。

## 0. 结论先行

1. **架构是健康的，数值是偏的。** 仓库已经有单一来源的 Token 管线（`packages/theme/src/ui.ts` → `gen-ui-tokens.mjs` → `tokens.generated.css`，`tokens.css` 产品角色，`themes.css` 唯一调色板）和 30 多个架构守卫。问题不在"没有设计系统"，而在于：①调色、字体、动效曲线是 Socrates 自定的"阅读色板 / Inter / 自定曲线"，与 ChatGPT 实测值有系统性偏差；②组件样式中仍有大量绕过 Token 的字面值。
2. **与 ChatGPT 的主要偏差**（详见 §2）：深色画布 `#161616` vs ChatGPT `#0d0d0d`（截图 `#0e0e0e`）；输入框 `#242424` vs `#212121`；用户气泡中性灰 `#262626` vs 截图海军蓝 `#173e75`；字体 Inter vs ChatGPT 系统字体栈；曲线 `cubic-bezier(0.16,1,0.3,1)` vs ChatGPT `cubic-bezier(0.2,0.8,0.2,1)`；菜单圆角 12 vs 16；对话框 16 vs 24；主按钮带斜面阴影 vs ChatGPT 扁平。
3. **字面值债务**（新守卫 `check-design-tokens.mjs` 计数，§4）：基线 32 个原始颜色、734 处字面间距、41 处字面行高、40 处字面时长、9 处字面曲线、5 处字面阴影、22 个 `!important`、TS/TSX 中 178 个颜色字面量、386 处 JSX 内联样式。本分支后：0 / 144 / 3 / 0 / 0 / 0 / 22 / 178 / 386。
4. **组件层基本收敛**：`src/react/ui/v3`（Button/Input/Textarea/Checkbox/Switch/Select/Badge/Skeleton/Form）、`src/react/ui/page`（PageHeader/Toolbar/SearchField/Tabs/FilterChip/IconAction/QuietSegmented/GroupRow/GroupCard/空/错/加载态）、`packages/ui/src/primitives`（UiButton/UiCard/UiIcon/UiPill/UiText）、`react/dialog/FoundationDialog`、`react/menu/FoundationMenu`。`src/react/**` 原生 `<button>` 已经为 0。剩余重复主要在**对话框**（9 个组件自建 `role="dialog"`）和 `packages/ui/src/study|exam` 的**内联样式**。

## 1. 方法与数据来源

| 来源 | 内容 | 位置 |
| --- | --- | --- |
| Dembrandt 0.45.0 对 `https://chatgpt.com`（未登录公开首页） | 桌面浅/深、手机浅/深 4 次提取：颜色、258 个 CSS 变量、39 组文字样式、圆角、阴影、动效、按钮 | `docs/design/dembrandt/chatgpt.com.*.json`、`*.tokens.json`（DTCG）、`chatgpt.com.dembrandt-design.md` |
| Playwright 计算样式探针（同一页面，1440×900 与 393×852，浅/深） | 输入框、侧栏行、按钮、标题、页脚的 computed style 与几何 | `docs/design/dembrandt/chatgpt.com.computed-probe.json` |
| 用户提供的 ChatGPT 手机截图（已登录，深色，2026-11-26 / 11-29） | 已登录画布、气泡、发送圆盘、抽屉、资料库、插件页 | 仓库外参考；取色见 §2 |
| 本仓库源码 | `frontend/src/styles/**`（67 个 CSS 文件，约 3.2 万行）、`src/react/**`、`packages/ui/src/**` | — |

**冲突裁决：截图优先**（用户已登录的真实界面），其次是 Dembrandt/探针实测，最后才是推断。

**运行说明。** 沙箱出网走带认证的代理，无头 Chromium 直接导航超时（第一次运行在 `page.goto` 90 s 超时）。改为：本地无认证转发代理 → 独立启动的 `chrome-headless-shell` → `BROWSER_CDP_ENDPOINT` 让 Dembrandt 通过 CDP 连接。没有使用 `--stealth`，没有登录，只访问一个公开页面 4+4 次。**限制**：未登录页面不含对话气泡、模型菜单、设置等已登录界面；`--mobile` 在 CDP 模式下截图仍是 1920 宽，手机几何以 Playwright 探针为准。此前 DESIGN.md 记录"不对 chatgpt.com 做程序化提取"，本次按用户的明确要求做了一次低频、只读、公开页面的样式采样，PR 中单独说明。

## 2. ChatGPT 实测 vs Socrates 现状

### 2.1 颜色

| 角色 | ChatGPT 实测 | 来源 | Socrates（main） | 偏差 |
| --- | --- | --- | --- | --- |
| 深色画布 | `#0d0d0d`（截图 `#0e0e0e`；未登录页 `#000`） | 截图 1000039184 取色；CSS 变量 `#0d0d0d` | `#161616` | 偏亮 9 级 |
| 深色侧栏 | 抽屉与画布同色；桌面侧栏一级 | 截图 / 探针 | `#1c1c1c` | — |
| 深色输入框 | `#212121` + `1px rgba(255,255,255,.15)` + `inset 0 0 1px rgba(255,255,255,.2)` | 探针 form；截图 `#202020` | `rgb(36 36 36)`，无内光 | 轻微 |
| 深色菜单/弹层 | `#212121` @94% | 探针 | `#2d2d2d` | 偏亮 |
| 深色控件填充 | `#303030`，边 `rgba(255,255,255,.15)` | 探针（手机按钮） | `#303030` | 一致 |
| 深色来源胶囊 | `#414141` | 截图 / 探针 | hover 6% | — |
| 深色正文 / 次要 | `#ffffff` / `#afafaf`（页脚 `#cdcdcd`） | 探针 / 截图 | `#ffffff` / `#a1a1a1` | 次要偏暗 |
| 用户气泡（深色） | 海军蓝 `#173e75`、白字 | 截图（用户账号为蓝色强调色） | 中性 `#262626` | **不一致** |
| 发送圆盘 | `#2f67c8`（截图）；网页蓝 `#3a83f7` / `#2451da` | 截图 / CSS 变量 | `rgb(59 111 214)` | 截图误差内，保留 |
| 浅色画布 / 侧栏 / 填充 | `#ffffff`（未登录 `#fcfcfc`）/ `#f9f9f9` / `#f3f3f3`（hover `#e8e8e8`） | CSS 变量、探针 | `#ffffff` / `#fafafa` / `#f2f2f2` | 轻微 |
| 浅色正文 / 次要 / 三级 | `#0d0d0d` / `#5d5d5d` / `#8f8f8f` | 探针 | `#000000` / `#4d4d4d` / `#666666` | 正文纯黑、次要偏深 |
| 浅色细线 | `rgba(0,0,0,.1)`；弱 `.05`；强 `.2` | 探针 | `#eaeaea` | 轻微 |

### 2.2 字体

| 项 | ChatGPT | Socrates（main） |
| --- | --- | --- |
| 字族 | `-apple-system-body, ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, "Apple Color Emoji", Arial, sans-serif` | 自托管 Inter → PingFang SC Web → Noto Sans SC |
| 正文 | 16/24（UI），对话正文 16/28 | 16/28 |
| 输入框 | 桌面 17/24，手机 16/24 | 16 |
| 首页问候 | 24/28 @400，+0.07px | 28/36 @400（手机 24/32） |
| 侧栏行 | 桌面 14/20 @400，高 36，圆角 10，内边距 8/10；手机抽屉 16/24 @500，高 44，圆角 12 | 14/20，36，10 |
| 对话框标题 | 20/25 @600；登录弹窗 24/32 | 各页不同 |
| 按钮 | 14/20 @600（胶囊）；页脚 12/16 | 14/20 @400–500 |

### 2.3 圆角 / 阴影 / 动效

| 项 | ChatGPT | Socrates（main） |
| --- | --- | --- |
| 圆角阶 | 10（行）· 12（手机行）· 16（菜单/弹层）· 20（手机菜单）· 24（卡片/对话框）· 28（输入框）· 40 顶（底部表单）· 999（按钮） | 6/10/12/16/24/28/999；菜单 12，对话框 16，按钮 10 |
| 菜单阴影 | `0 8px 12px rgba(0,0,0,.08)` + `0 0 1px` 描边 | `0 2px 6px …, 0 12px 28px -12px …` |
| 对话框阴影 | `0 18px 48px rgba(0,0,0,.12)` | 同菜单 |
| 输入框阴影（浅） | `0 0 0 1px rgba(0,0,0,.04), 0 2px 8px rgba(0,0,0,.04), 0 4px 80px 8px rgba(0,0,0,.024)` | none |
| 主按钮 | 扁平，无阴影 | 内高光 + 投影 |
| 时长 | 150 ms / 220 ms / 240 ms | 80/135/140/150/160/180/200/220/250 ms 及 40 处字面值 |
| 曲线 | `ease`、`cubic-bezier(0.2, 0.8, 0.2, 1)` | `(0.16,1,0.3,1)`、`(0.22,1,0.36,1)`、`(0.2,0,0,1)`、`(0.4,0,0.2,1)` 等 9 处字面曲线 |

### 2.4 断点

`@media` 统计：`max-width:768px` 146 次、`min-width:769px` 33 次为主断点；另有 520（6）、640（3）、720（2）、480（2）、360/359（各 1）、`min-width:1200px`（1）零散断点。ChatGPT 的侧栏在 768 附近折叠为抽屉，主断点一致；零散断点集中在资料库/插件目录与图表，建议后续收敛到 `breakpoints` Token（`packages/theme/src/tokens.ts`：480 / 768 / 1200）。

## 3. 组件与交互状态

| 组件 | 现状 | 问题 |
| --- | --- | --- |
| Button | `react/ui/v3/button.tsx`、`packages/ui` `UiButton`、`polish/buttons.css` `.btn*`（几乎不用） | 三套语法并存；`.btn-primary` 带斜面阴影（ChatGPT 扁平） |
| IconButton | `react/ui/page/PageIconAction.tsx`（`PageIconButton` / `PageIconLink`） | 统一度高；桌面 36、手机 44 |
| Input / Search | `v3/input.tsx`、`page/PageSearchField.tsx` | 桌面 42 搜索胶囊；手机由 `mobile-directories.css` 钉在 36 |
| Textarea / Composer | `v3/textarea.tsx`；输入框由 `parity/composer-unified.css` 唯一拥有 | 健康（有 `check-composer-css`） |
| Dialog / Sheet | `react/dialog/FoundationDialog.tsx`（7 处使用） | **9 个组件自建 `role="dialog"`**：ChatConfiguration、TurnEvidence、CommandPalette、DetailSurfaceView、ImageLightbox、workspace.dialogs、TagEditorPopover、SourcesPanel、TutorExplorationDialog |
| Menu | `react/menu/FoundationMenu.tsx`、`DeferredMenu.tsx` | ComposerToolsMenu 另有实现（消息右键菜单经核实已走 FoundationMenu） |
| Tabs / Segmented | `page/PageTabs.tsx`、`page/QuietSegmented.tsx`、`v3` 无 | 两套 |
| Chip / Pill | `page/PageFilterChip.tsx`、`UiPill` | — |
| ListRow / Card | `page/GroupRow.tsx`、`GroupCard.tsx`、`SectionCard.tsx`、`UiCard` | — |
| Tooltip | 无共享组件；`--ui-tooltip-*` Token 存在 | 缺口（侧栏图标栏与消息工具栏各自复制一份 `::after` 气泡） |
| Avatar | 无共享组件；`--ui-avatar-bg` 角色 | 缺口 |

交互状态由守卫保护：`check-focus-ring`（双环、≥3:1）、`check-button-sizes`（32/40/44 阶梯）、`check-font-weight`、`design-system-contract.spec`（悬停透明、键盘焦点、Esc 归还焦点、减少动态）。禁用态统一 `--ui-opacity-disabled: .45`；加载态 `--ui-loading-feedback-delay: 240ms`。

## 4. 字面值计数（`node scripts/check-design-tokens.mjs --report`）

| 计数器 | main（前） | 本分支（后） | 说明 |
| --- | ---: | ---: | --- |
| rawColor（CSS 原始颜色，不含 var() 回退与 token 驱动的 hsl(var()) ） | 32 | **0** | 新增遮罩、模式徽章 Token |
| literalSpacing（margin/padding/gap/inset 的 px） | 734 | **144** | 精确命中 4px 阶的值改为 `--ui-space-*`；剩余为 3/5/7/9/18/22/28 等非阶梯值 |
| literalRadius | 0 | 0 | 既有守卫已清零 |
| literalFontSize（px） | 7 | **1** | |
| literalLineHeight（px） | 41 | **3** | 新增 `--ui-line-*` 行高阶 |
| literalShadow | 5 | **0** | ChatGPT 扁平按钮 |
| literalDuration | 40 | **0** | 新增 instant/quick/crossfade/slide/medium-slow/reveal/breathe/slow |
| literalEasing | 9 | **0** | 统一到 `--ui-ease-out`（ChatGPT 曲线）与 `--ui-ease-in-out` |
| transitionAll | 0 | 0 | |
| important | 22 | 22 | 基础重置、强制颜色、第三方覆盖，见下 |
| tsRawColor（TS/TSX 颜色字面量） | 178 | 178 | 63 个在 `connector-icons.ts`（第三方品牌色，合理）；可视化调色 47 个 |
| inlineStyle（JSX `style={{…}}`） | 386 | 386 | 集中在 `packages/ui/src/study`、`exam`（KnowledgeMap 42、DiagnosticPanel 35、exam/controls 33、MistakeBook 27） |

`!important` 分布：`foundations/base.css` 5、`layout/app-shell.css` 5、`components/visualization-states.css` 4、`polish/auth.css` 3、`components/input.css` 2，其余各 1。既有 `css-debt` 基线 22，只降不升。

其他既有债务计数（`check-css-debt`）：ID 选择器 44、`@keyframes` 42、hex 0、字面圆角 0、字面字号 0。

## 5. 改造决定（摘要，详见 DESIGN.md）

- 调色板对齐 ChatGPT：深色阶梯 `#0d0d0d → #171717 → #212121 → #2a2a2a`；浅色 `#ffffff → #f9f9f9 → #f3f3f3 → #ffffff`；文字 `#0d0d0d / #5d5d5d`、`#ffffff / #afafaf`；细线 `rgba(0,0,0,.1)` / `rgba(255,255,255,.1)`；输入框 `#212121`；深色用户气泡 `#173e75`。
- 字体：改用 ChatGPT 的系统字体栈，中文仍落到可部署的 PingFang SC Web / Noto Sans SC。
- 动效：`--ui-ease-out` = `cubic-bezier(0.2, 0.8, 0.2, 1)`，220 / 240 ms 对齐。
- 圆角：菜单 16、对话框 24、按钮胶囊、气泡 22。
- 守卫：新增 `check-design-tokens.mjs`（只降不升），接入 `npm run lint`。
- 视觉回归：新增 `e2e/design-system-visual.spec.mjs`（8 个界面 × 深浅 × 393/1440 = 32 张基线）。

## 6. 未完成 / 建议后续

1. 9 个自建对话框迁到 `FoundationDialog`；ComposerToolsMenu 迁到 `FoundationMenu`（复核：右键菜单已在 FoundationMenu 上；ComposerToolsMenu 的手机底部面板 / 两级页面 / 键盘焦点行为 Base UI 不支持，暂不迁移，见 DESIGN.md §4）。
2. 新增共享 `Tooltip`（已完成：`react/ui/Tooltip`）、`Avatar`（已完成）；`PageTabs` 与 `QuietSegmented` 合并为一个 SegmentedControl。
3. `packages/ui/src/study|exam` 的 386 处内联样式改为类名 + Token。
4. 剩余 144 处非阶梯间距逐个判断：并入阶梯或登记为几何常量。
5. 浅色模式用户气泡：ChatGPT 蓝色强调色下的浅色气泡没有截图，本分支保留中性 `#f3f3f3`；需要一张浅色已登录截图确认。
6. Android 原生端（`packages/theme/src/fonts.ts`、Compose 主题）仍用 Inter 与旧色板，不在本次 Web 范围。
