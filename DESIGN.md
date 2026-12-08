# Socrates Web 设计系统

Socrates 是帮学生理解、推导和验证问题的苏格拉底式 AI 导师。**让对话的骨架熟悉，让读题、推导、自测和核对原文成为 Socrates 的辨识点。** ChatGPT 的公开 Web 布局提供对照；Socrates 自己的可读性、响应式布局和动作反馈决定如何落地。

以下尺寸均为 CSS px，默认字体缩放。历史对照值保留在表里；更新产品 Token 时，记录实际使用场景和验证依据。

## 1. 原则

1. **熟悉的布局，明确的证据。** 公开可观察的 ChatGPT Web 用来比较层级、控件位置和互动，不是内部设计规范。区分公开测量、从样本推导、以及予以验收的 Socrates 设计决定。
2. **正文优先，学习反馈体现品牌。** 中英文与数学混排、来源和自测应在手机和桌面清楚可读。优先把现有品牌强调色用在学习进度、当前来源或主要学习动作，不为每个按钮上色，不引入第三方商标、字体文件或图片资源。
3. **同一种动作保持稳定。** 起草和流式生成不挪动无关控件；打开与关闭返回同一上下文；弹层不挡仍可操作的内容。遵守系统减弱动态效果，不为装饰拖长响应。
4. **一处只设一个主要动作。** 与 ChatGPT 一样：输入框里只有发送 / 停止是实心圆盘；列表页的“新建”是白色（浅色为墨色）圆形 “+”；其余动作默认透明，悬停才有底色。
5. **可访问性不让步。** 对齐 ChatGPT 的同时保留既有守卫：对比度测试、焦点双环（≥3:1）、44 px 触控热区、`prefers-reduced-motion`、强制颜色模式。普通文字与传达信息的启用态占位提示在实际背景上达到 AA；真正禁用的控件不要混用该角色。

## 2. Token 的唯一来源

| 层 | 修改位置 | 职责 |
| --- | --- | --- |
| 基础 | [packages/theme/src/ui.ts](packages/theme/src/ui.ts)、[tokens.ts](packages/theme/src/tokens.ts) | 字族、字阶、间距、圆角、阴影、动效。由 [生成脚本](scripts/gen-ui-tokens.mjs) 写成 `frontend/src/styles/foundations/tokens.generated.css`，不手改生成文件。 |
| 产品语义 | [tokens.css](frontend/src/styles/tokens.css) | 把基础值映射成产品角色（热区、行高、时长、遮罩、z-index…）。 |
| 配色 | [themes.css](frontend/src/styles/themes.css) | 浅 / 深色（及暖色 philosophy 方案）的唯一调色板。业务 CSS 只读 `--ui-*` 角色。 |
| 原生投影 | [rn.ts](packages/theme/src/rn.ts) | 共享包的十六进制投影；`check-surface-ladder` 保证三处一致。 |
| 组件 | [src/react/ui](frontend/src/react/ui)、[page-kit.css](frontend/src/styles/features/page-kit.css)、[packages/ui primitives](packages/ui/src/primitives) | 组件结构、尺寸和状态。不新建替代库。 |

### 2.1 图标只有一个来源

| 项 | 规则 |
| --- | --- |
| 字形 | 全部来自 OpenAI Apps SDK UI（`@openai/apps-sdk-ui/components/Icon`）的 24px 实心字形。由 [sync-apps-sdk-icons.mjs](frontend/scripts/sync-apps-sdk-icons.mjs) 的 `roles` 表按需拷入 `frontend/src/ui/icons/*.generated.ts`，路径数据与上游逐字一致（含 `0 0 18 18` / `0 0 20 20` 两个非标准网格）。 |
| 渲染 | 只有一处渲染器：React 用 `<Icon name>`（[Icon.tsx](frontend/src/react/icons/Icon.tsx)），壳层与 HTML 用 [interfaceIcons.ts](frontend/src/ui/icons/interfaceIcons.ts) 的 `interfaceIcon()`。两者读同一张表，默认 16px。 |
| 名字 | 业务只写角色名（`search`、`folder`、`close`…），不写 SDK 组件名，也不写像素几何。 |
| 例外 1：品牌 | 厂商商标（connector 目录、ProviderMark、GitHub 登录、微信文件）保留原始品牌 SVG，属否定性使用，不进字形表。微信是唯一在内联处的品牌字形（`iconRegistry.tsx` 的 `BRAND_MARKS`）。 |
| 例外 2：绘图 | 图表、Mermaid、数学与命令式渲染器（`src/render/**`、`intelligent-ui` 的演示与图表）自己输出 `<svg>`，那不是 UI 图标。 |
| 守卫 | `check-icon-provenance.mjs`（`lint:icons`）拒绝第二个图标库、白名单外的内联 `<svg>`、白名单外读生成表，并把品牌例外钉死为 1 项。 |

新增一个图标 = 在 `roles` 表加一行 → `node frontend/scripts/sync-apps-sdk-icons.mjs` → 用角色名。SDK 有 755 个字形，够用，不要再手绘。

## 3. Token 表（含 ChatGPT 来源值）

来源缩写：**D** = Dembrandt 0.45.0 / Playwright 计算样式探针，chatgpt.com 公开首页，2026-12-07（原始数据在 [docs/design/dembrandt](docs/design/dembrandt)）；**推导** = Dembrandt 采不到（已登录界面），取最近的 Dembrandt Token。不使用截图取色。

### 3.1 颜色 · 深色（`[data-mode='dark']`）

| Token | 值 | ChatGPT 来源 | 备注 |
| --- | --- | --- | --- |
| `--ui-bg-page` | `#0d0d0d` | D 调色变量 `#0d0d0d`（出现 20 次，最高置信；未登录页 body 为 `#000`） | 原 `#161616` |
| `--ui-bg-rail` | `#171717` | 推导：D 画布 `#0d0d0d` 与面板 `#212121` 之间一级（桌面 `aside` 与画布同为 `#000`） | 阶梯守卫要求四级不同 |
| `--ui-bg-panel` / `--ui-bg-ask` / `--ui-bg-composer` / `--popover` | `#212121` | D 输入框 `rgb(33,33,33)`、菜单 `#212121 @94%`、手机抽屉 `aside` `rgb(33,33,33)` | 原 `#232323` / `rgb(36,36,36)` / `#2d2d2d` |
| `--ui-bg-elevated` | `#2a2a2a` | 阶梯第四级（ChatGPT 抬起表面在 `#212121`–`#303030` 之间） | |
| `--ui-bg-control` | `#303030` | D 手机圆形按钮 `rgb(48,48,48)` | 未变 |
| `--ui-bg-bubble` | `#303030` | 推导：D 手机圆形控件填充 `rgb(48,48,48)`（气泡只在已登录页） | 原 `#262626`；上一轮按截图用过 `#173e75`，已撤回 |
| `--ui-text-primary` | `#ffffff` | D `rgb(255,255,255)` | |
| `--ui-text-secondary` | `#cdcdcd` | D 深色次要文字 `rgb(205,205,205)` | 原 `#a1a1a1` |
| `--ui-text-tertiary` | `#999999` | ChatGPT `#8f8f8f` 在 `#2a2a2a` 上 <4.5:1 | 保留合规值 |
| `--ui-border-default` | `rgb(255 255 255 / 10%)` | D 侧栏 / 卡片边 `rgba(255,255,255,.1)` | 原 9% |
| `--ui-border-strong` / `--ui-composer-border` | `rgb(255 255 255 / 15%)` | D 输入框 / 控件边 `rgba(255,255,255,.15)` | |
| `--ui-composer-shadow` | `inset 0 0 1px rgb(255 255 255 / 20%)` | D 输入框 | 原 none |
| `--ui-accent-action` | `rgb(58 131 247)` `#3a83f7` | D 实心 CTA（手机“新聊天”）`rgb(58,131,247)`，字色 `#f6f9ff` | 浅色同值；浅色链接文字用 D `#2451da`（`--ui-link-text`，保 AA） |

### 3.2 颜色 · 浅色（`[data-mode='light']`）

| Token | 值 | ChatGPT 来源 | 备注 |
| --- | --- | --- | --- |
| `--ui-bg-page` / `--ui-bg-elevated` | `#ffffff` | D 输入框 / 手机抽屉 `#fff`；D 未登录 body `#fcfcfc` | 画布暂留 `#fff`：白纸阶梯策略（`themePalette.test`、`surface-ladder` 守卫）要求画布 = 抬起表面；改 `#fcfcfc` 需先改策略 |
| `--ui-bg-rail` | `#f9f9f9` | D 调色变量 `#f9f9f9` | 原 `#fafafa` |
| `--ui-bg-panel` / `--ui-bg-control` / `--ui-bg-bubble` | `#f3f3f3` | D 调色变量 `#f3f3f3`、侧栏登录按钮 `rgb(243,243,243)`；气泡为推导 | 原 `#f2f2f2` |
| `--ui-text-primary` | `#0d0d0d` | D 正文 `rgb(13,13,13)` | 原纯黑 |
| `--ui-text-secondary` | `#5d5d5d` | D 次要 `rgb(93,93,93)` | 原 `#4d4d4d` |
| `--ui-text-placeholder` | `#8f8f8f` | D `rgb(143,143,143)` | |
| `--ui-text-tertiary` | `#666666` | ChatGPT `#8f8f8f` 在白底 3.3:1 | 保留合规值 |
| `--ui-border-default` | `rgb(0 0 0 / 10%)` | D 输入框 / 侧栏边 `rgba(0,0,0,.1)` | 原 `#eaeaea` |
| `--ui-composer-shadow` | `0 0 0 1px rgb(0 0 0/4%), 0 2px 8px rgb(0 0 0/4%), 0 4px 80px 8px rgb(0 0 0/2.4%)` | D 输入框 | 原 none |
| `--ui-shadow-popover` | `0 8px 12px rgb(0 0 0/8%), 0 0 1px rgb(0 0 0/18%)` | D 菜单 `0 8px 12px rgba(0,0,0,.08)` + `0 0 1px` 描边 | |
| `--ui-shadow-dialog` | `0 18px 48px rgb(0 0 0/12%)` | D 对话框 | |

语义色（`--ui-danger/success/warning/info`）沿用既有 AA 调校值；ChatGPT 实测红 `#dd312e`/`#ba2623`、绿 `#318542`、黄 `#fcc600` 记录在 Dembrandt 原始 JSON 中，作为后续调校参考。

### 3.3 字体

| Token | 值 | ChatGPT 来源 |
| --- | --- | --- |
| `--ui-font-ui` / `--font-sans` | `"Noto Sans SC", ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, "PingFang SC", "Microsoft YaHei", "Noto Sans SC Symbols", "Apple Color Emoji", Arial, sans-serif, …` | D `-apple-system-body, ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, "Apple Color Emoji", Arial, sans-serif`；中文优先自托管思源黑体（Noto Sans SC），苹方、微软雅黑仅用于回退；限定 CJK unicode-range，拉丁与代码保留原有系统字体 |
| `--ui-font-ui-mono` | `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", …` | ChatGPT 代码字体栈 |
| `--ui-type-greeting-*` | 24 / 28 @400，+0.07px | D 首页问候（桌面与手机相同） |
| `--ui-type-body-*` | 16 / 28 @400 | ChatGPT 对话正文 |
| `--ui-type-body-sm-*` | 14 / 20 @400 | D 侧栏行、按钮 |
| `--ui-type-title-*` | 20 / 28 @500 | D 对话框标题 20/25 @600（待统一） |
| `--ui-line-micro … --ui-line-prose` | 14 / 16 / 18 / 20 / 22 / 24 / 26 / 28 | ChatGPT 行高阶：12/16、14/20、16/24、正文 28 |

字重只读 Token（`check-font-weight`）；深色界面把 500/700 降到 450/600。

### 3.4 间距

`--ui-space-xxs 2 · xs 4 · 1-5 6 · sm 8 · 2-5 10 · md 12 · 3-5 14 · lg 16 · (foundation-md 20) · xl 24 · xxl 32 · (foundation-xxl 48)`。半步（6/10/14）对应 ChatGPT 所用 Tailwind 的 1.5 / 2.5 / 3.5。实测：侧栏行内边距 8/10（D），手机抽屉行 8/12（D），胶囊按钮水平 12–16（D），输入框两侧外边距 12（D 手机）。

### 3.5 圆角

| Token | 值 | ChatGPT 来源 |
| --- | --- | --- |
| `--ui-radius-sidebar-row` / `--ui-radius-control` | 10 | D 侧栏行 10 |
| `--ui-radius-md` | 12 | D 手机抽屉行 12 |
| `--ui-radius-popover` | 16 | D 菜单 / 附件菜单 16（原 12） |
| `--ui-radius-dialog` / `--ui-radius-sheet` | 24 | D 登录对话框、卡片 24（原 16） |
| `--ui-radius-bubble` | 24 | 推导：D 圆角阶梯 16 / 24 / 28 / 999 中卡片与大按钮的 24（原 20） |
| `--ui-radius-composer` | 28 | D 输入框 `form` 28 |
| `--ui-button-radius` / `--ui-radius-pill` | 999 | D 所有按钮 999（原 10） |

**图标圆润度。** Socrates 线条图标采用 24 单位网格、1.5px 描边、圆形端点与圆形连接；文件夹、面板、图片等外轮廓采用 3–4 单位的真实圆角弧线，箭头和折线采用平滑转角。不重复描边已填充的图形，品牌 SVG 保持原始几何。

### 3.6 阴影 / 层级

静态平面只靠一条细线或背景层级；阴影只给输入框、菜单和对话框（数值见 3.1 / 3.2）。ChatGPT 的实心按钮是**扁平**的：`.btn-primary` 不再带内高光和投影。`--ui-z-*` 阶梯：header 20 · panel 30 · menu 40 · backdrop 80 · drawer 90 · popover 200 · modal 400 · sheet 1600（`check-z-index`）。

### 3.7 动效

| Token | 值 | ChatGPT 来源 |
| --- | --- | --- |
| `--ui-ease-out` / `--ui-motion-ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | D 自定义曲线（原 `(0.16, 1, 0.3, 1)`） |
| `--ui-ease-standard` | `ease` | D 最常用曲线 |
| `--ui-duration-fast` / `-hover` | 150 ms | D 0.15s |
| `--ui-duration-normal` / `--chat-motion-duration` / `--ui-motion-medium` | 220 ms | D 0.22s |
| `--ui-duration-drawer` | 240 ms | D 0.24s（原 250） |
| 其余 `--ui-duration-*` | instant 100 · quick 120 · panel 140 · segment 160 · crossfade 180 · spatial 200 · slide 260 · medium-slow 300 · reveal 350 · slow 800 · pulse 1200 · breathe 1400 · pulse-slow 1600 | 既有节奏，统一成 Token |

减少动态时一律降到 0；不写 `transition: all`。

### 3.8 断点

主断点 768 / 769（侧栏 ↔ 抽屉，与 ChatGPT 一致）。共享 Token：`breakpoints` = 480 / 768 / 1200（`packages/theme/src/tokens.ts`）。手机密度是单独钉住的参考（`mobile-directories.css`、`docs/ref/mobile-reference-*.md`），不向桌面对齐。

## 4. 组件规范与状态

Web 基础控件、通用图标与交互状态优先使用 OpenAI Apps SDK UI，沿用 Socrates 的单一主题 Token。已有官方等价项的控件只留一个实现，不加备用渲染；专用的消息流、移动抽屉和文件渲染保留其行为，内部仍复用官方通用控件。实际使用入口见 [SDK 组件覆盖表](docs/design/apps-sdk-ui-coverage.md)。

| 组件 | 实现 | ChatGPT 形状 | 状态 |
| --- | --- | --- | --- |
| Button | `react/ui/v3/button.tsx`、`UiButton` | 胶囊，14/20 @600，高 36–44；实心为墨色（浅）/ 白色（深），扁平；描边版 1px `rgba(…,.2)` | hover 底色加深；focus-visible 双环；active 不缩放超过 0.975；disabled 0.45 |
| IconButton | `PageIconButton` / `PageIconLink` | 圆形透明，桌面 36、手机 44，图标 20 | 静止透明，悬停 `--ui-bg-hover` |
| Input / SearchInput | `v3/input.tsx`、`PageSearchField` | 描边胶囊（手机 36，桌面 42） | 占位 `--ui-text-placeholder`；清空不清筛选 |
| Composer | `parity/composer-unified.css`（唯一拥有者） | `#212121` / 白，圆角 28，`+` 左、麦克风与蓝色发送圆盘右 | 空时圆盘弱化，有字时实心 |
| Dialog / Sheet | `react/dialog/FoundationDialog`（共享框架 `.ui-dialog-surface`） | 圆角 24，`--ui-shadow-dialog` | Esc 关闭并归还焦点；危险操作用文字 + `--ui-danger`。**所有模态框都用它**：确认、存储、提示词模板、研究报告、快捷键、导师探索（`TutorExplorationDialog`，2026-12-07 迁入）。尚未迁移的模态：`CommandPalette`（旧的 hydration 垫片依赖常驻的 `#cmdKOverlay`）、`ImageLightbox`（缩放 / 键盘翻页自管）。`role="dialog"` 的**非模态**浮层不走 FoundationDialog：`ChatConfiguration` 弹出面板、`TurnEvidence` 来源悬停预览、`TagEditorPopover` 内容、`DetailSurfaceView` 侧边抽屉。 |
| Menu | `react/menu/FoundationMenu`（经 `DeferredMenu` 懒加载） | 圆角 16，行高 36–46，图标在左 | 从触发点打开；点击外部 / Esc 关闭。消息右键 / 长按菜单也走它（`useMessageContextMenu` 只提供 `anchor`）。**唯一例外：`ComposerToolsMenu`（输入框 `+`）**——手机上是带遮罩的底部面板、两级页面横滑、Esc 先返回上一级、手机键盘聚焦时不抢焦点、由旧 DOM 触发器按 id 驱动并按模式自定位；Base UI Menu 不提供这些，迁移会改变行为，因此保留，视觉 Token 与 `.anchored-menu` 相同。 |
| Tabs / Segmented | `PageTabs`（`role="tablist"`，切换面板）、`QuietSegmented`（单选值） | 药丸选中（深色 `#262626`–`#303030`） | 选中有填充 + 文字。两者外观一致、语义不同（tab 控制面板，segmented 设置一个值），因此保留两个组件，不合并成一个 ARIA 角色。 |
| Avatar | `react/ui/page/Avatar`（`.ui-avatar`，零优先级底盘） | 实心圆 + 首字母；侧栏 / 设置为强调色，个人资料头为中性 `--ui-bg-control` | 尺寸由宿主类决定（`user-avatar` 32、`settings-account-avatar` 44…）；有名字相邻时 `aria-hidden` |
| Tooltip | `react/ui/Tooltip`（`<Tooltip label side>` 或 `tooltipClass(side)`；样式 `components/tooltip.css` 的 `.ui-tooltip`） | 小胶囊，`--ui-tooltip-*` Token，读宿主 `aria-label` | 悬停等 `--ui-tooltip-delay`，键盘焦点立即；触屏不显示；禁用 / 菜单展开时隐藏。已用于收起侧栏图标栏（右侧）与消息工具栏 / 版本切换（上方）。其余图标按钮仍用原生 `title`（`chrome-i18n.spec` 锁定其文案），留待逐个迁移。 |
| Chip / Pill | `PageFilterChip`、`UiPill` | 来源胶囊 `#414141`（深） | |
| ListRow | `GroupRow`、侧栏 `.recent-item` | 无背景、无分隔（插件页）或 1px 分隔（资料库列表） | 当前行 8% 墨色 |
| Card | `GroupCard`、`SectionCard`、`UiCard` | 圆角 24–28，`#262626` 平面 | 不嵌套卡片 |

**Do**：读 `--ui-*` 角色；新角色先在 `tokens.css` 用别名起步；交互状态四件套（hover / focus-visible / active / disabled）都要有。
**Don't**：在组件里写十六进制或 `rgb()`；写 px 时长、曲线、阴影；为单个页面新建主题色；复制 OpenAI 商标或字体文件。

## 5. 新增 UI 的步骤

1. 先在本文第 3 节找到 ChatGPT 的对应角色；找不到时，在 ChatGPT 里找最接近的界面，量出值，写进对应 Token 表（来源一栏必填）。
2. 优先复用第 4 节组件；确需新组件，放进 `src/react/ui/` 并接入现有守卫。
3. 只写 `var(--ui-…)`；`npm run lint:design-tokens` 会拒绝新增的原始颜色、字面时长 / 曲线 / 阴影 / 行高 / 字号 / 间距。
4. 在 393 px 与 1440 px、深浅两色下自查，再跑视觉回归（第 6 节）。

## 6. 验证

逐页和逐控件验收见 [Socrates Web · 逐控件验收](docs/design/control-and-page-review.md)。

1. `cd frontend && npm run lint && npm run build`。`lint` 包含 `check-design-tokens`（只降不升，`--report` 看分布、`--list <counter>` 看位置、`--update` 只能下调基线）、`check-surface-ladder`、`check-css-debt`、`check-button-sizes`、`check-focus-ring`、`check-font-weight`、`check-cjk-punctuation-fonts`、`check-i18n-locales` 等。
2. `npm run test:e2e:required -- e2e/design-system-contract.spec.mjs`：计算样式与交互契约（必须通过）。
3. **视觉回归**：`npm run test:visual`（`e2e/design-system-visual.spec.mjs`）锁定首页、富内容对话、侧栏 / 抽屉、资料库、插件、设置、`+` 菜单、确认对话框 × 深 / 浅 × 393 / 1440，共 32 张基线（`e2e/design-system-visual.spec.mjs-snapshots/*-chromium-linux.png`）。接口全部 mock，时钟冻结在 2026-12-07 09:00 +08:00，禁用动画与光标，等待字体，屏蔽相对时间；阈值 `maxDiffPixelRatio 0.01`。
   - 有意改动外观后：`npm run test:visual:update`，并在 PR 里附上新旧对比。
   - 基线文件名只含操作系统（`-chromium-linux.png`），不含 CPU 架构，同一组文件用于 linux-arm64 沙箱与 CI 的 ubuntu x64。产品拉丁字体使用系统字体栈，会随机器解析成不同字体，所以**只在像素测试里**把 `--ui-font-ui` / `--ui-font-ui-mono` 指向自托管的 Inter / Geist Mono / Noto Sans SC（`FONT_PIN`），并在每次截图前按当前文字逐字重加载字体子集（沙箱和 CI 镜像都没有系统中文字体，子集未到会出现豆腐块）。剩余的抗锯齿差异由 `maxDiffPixelRatio 0.01` + 像素阈值 0.05（Playwright 默认 0.2 会让 `#212121`→`#0d0d0d` 这种整块深色表面变化完全不被计为差异） 吸收。真实字体栈由第 2 步的计算样式契约覆盖。CI 的 `visual` 项目是建议性的（`continue-on-error`，重试 1 次）。
   - 如需与 CI 逐像素一致（例如在 macOS / Windows / arm64 上更新），用 `npm run test:visual:update:docker`（`mcr.microsoft.com/playwright:v1.61.1-noble`，`--platform linux/amd64`，node_modules 放在 Docker 卷里，不污染本机），或直接取 CI `playwright-report` 构件里的 `*-actual.png` 替换基线。
4. 全量回归与 main 已有的失败分开统计；不随手更新别人的预期。

## 7. 参考数据

- Dembrandt 原始输出：[docs/design/dembrandt](docs/design/dembrandt)（桌面 / 手机 × 浅 / 深，DTCG Token，计算样式探针）。
- 审计与前后计数：[docs/audits/2026-12-07-design-system-audit.md](docs/audits/2026-12-07-design-system-audit.md)。
- 设计评审方法：[Anthropic Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)。用真实的中文题目、公式和讲义检验排版；边框、编号与动效必须解释结构或操作，不为营造氛围而增加装饰。保留 Socrates 自己的视觉方向。
- 截图参考说明：`docs/ref/` 与 `docs/design/chatgpt-*.md`（带日期的快照）。
- 采样方式：一次性、只读、未登录的公开首页样式采样，不登录、不提取对话内容；不引入 OpenAI 的字体、图标或图片文件。

## 视觉验收：对话入口、工具和设置

Socrates 的主界面是提问与阅读的工作区，不是展示功能的落地页。Apps SDK UI 提供控件的样式与状态；对话顺序、留白、内容宽度和工具出现的时机由 Socrates 统一决定。不要为已经有 SDK 等价项的基础控件引入第二套库。

- **参照按端区分。** 桌面以 ChatGPT 公开网页为标尺：实测 1363×936 下，浅色首页输入框约 768×52 CSS px，标题 24/28、字重 400。移动网页以用户提供的 Chrome 截图为准：顶部切换、正文留白、贴底双行输入；录屏以外不推测动效时长。原生 App 截图仅用于借鉴正文内的工具进度，不将其底部导航或单行继续输入照搬到移动网页。
- **让正文先被看到。** 不用起始建议墙或多个高对比主操作填满留白。工具默认以短状态出现在回答里，需要时再展开查看来源与细节；打开仍停留在当前阅读位置。菜单图标只给需要辨识的动作上色。
- **让状态可信。** 失败不能被其他设置的成功掩盖；重试只提交未同步的最新操作，不回退较新的选择。设备内设置不冒充账号同步。保留可见的键盘焦点以及比图标更大的点击区域。
- **回归看真实样式。** 用相同尺寸、主题、测试数据对照；不在截图里强行替换线上字体。除静态图外，测键盘焦点、窄屏无溢出、交互不跳位和系统减少动效。截图不能证明原生设备、麦克风或线上账号行为。

依据：[Apple HIG：布局](https://developer.apple.com/design/human-interface-guidelines/layout)、[Apple HIG：反馈](https://developer.apple.com/design/human-interface-guidelines/feedback)、[OpenAI：插件 UI 指南](https://developers.openai.com/plugins/concepts/ui-guidelines)、[OpenAI：产品界面设计](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4)、[Lobe UI：语义色彩](https://ui.lobehub.com/design-tokens)、[Linear：界面改版复盘](https://linear.app/now/behind-the-latest-design-refresh)。

模型选择是菜单，不是设置表。选中者排首，各模型同层可选；四项以内不展示搜索。需要时按名称、供应商和模型 ID 查找，重名才展示完整区分信息。「回答方式」集中思考强度和速度，悬浮的快捷滑杆仍可用；模型身份、能力和管理只去设置。桌面面板最多 288px，手机首页快捷层最多 256px；这些尺寸供设计对照，不是上线门槛。

测试只保护用户能察觉的结果：能选中模型，搜索能找到正确项，弹层不挡操作，退出后焦点回去。字号、间距、阴影、图标路径和像素位置是可迭代的设计选择，放在截图和本文件中，不写成阻塞上线的精确断言。测试应在名称或一句注释里说明它防止哪种真实用户问题；不为同一行为重复布置视觉、结构和实现测试。


## 页面与交互共用语法

**先看内容，再看工具。** Anthropic 的 [Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) 提醒我们只有表达结构时才加分隔线、边框或标签；OpenAI 的 [应用界面设计](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4) 以清楚的层级代替多层卡片；[Grok 官方演示](https://grok.com/product/grok) 在输入区只显示简短状态，不让配置和内容争先。它们是参考，不替换 Socrates 的品牌和学习流程。

| 场景 | 第一层负责什么 | 详情放在哪 |
| --- | --- | --- |
| 首页 / 对话 | 写一句话、发送、阅读答案 | 模型只选模型，回答选项单独；工具/来源在答案里按需展开 |
| 侧栏 / 对话查找 | 新建、搜索、找回最近对话 | 低频工作区统一到更多；当前页与会话位置始终可确认 |
| 资料库 | 找一个文件，或上传 | 同一套筛选/视图；预览在原上下文打开，格式不支持时明确给下载 |
| 项目 | 继续已有项目，或新建 | 草稿、成员和会话属于项目内，不在列表重复展示 |
| 定时任务 | 看任务何时跑，暂停或新建 | 模板放创建流程，任务出错在原行可恢复 |
| 插件与连接 | 找工具、看是否已连接 | 授权、到期和重连在连接详情，不能只靠颜色表示 |
| 图片 / 助手 / 站点 / Canvas | 看作品，进入创作 | 站点发布、模型配置与编辑器工具各在自己的工作面 |
| 设置 / 账号档案 | 找到一项偏好，理解改了什么 | 模型事实和密钥在模型页；设备内偏好不显示账号同步成功 |
| 登录 / 分享 / 预览 | 当前窗口只有一个主要目的 | 内容和后果先写清；替换或撤销共享必须用明确动作 |
| 辅导 / 诊断 / 考试 | 先读题或当前步骤，再回答 / 提交 | 条件、进度、反馈跟着题目走；提交前不得丢草稿 |
| 管理 | 了解状态并做已获授权的管理 | 高影响动作独立并有确认，视觉精简不改变权限 |
| 消息正文 / Markdown / 图表 | 读结论和推导，验证证据 | 引文能追到来源；折叠不是隐藏错误，不搬出对话做第二个导航 |

组件优先用现有的 Button、PageHeader、PageToolbar、GroupRow、Dialog、表单与空状态。一个画布，标题下是工作内容；只有可独立交互或需要分组的对象才加卡片。强调色用于选中、主要操作和必要的状态。空、失败、加载不是三套新页面：保留标题和可用动作，原地说明或恢复。用有名称的控件和标准键盘操作，关闭回到触发点；动效只解释位置或状态变化。账号、授权、预览、危险操作采用原来的数据和权限边界。

这是 Web 设计合同；原生 Android 按同一信息层级用 Compose 实现，不把 Web 的导航和 CSS 强塞给原生。不因样式变动新加固定坐标测试；验证相应的主流程即可。

### 对齐基准

桌面首页输入框、对话正文与会话输入框共用同一列宽和响应式边距；手机共用页面边距与底部安全区。首页发送第一条消息时，手机输入框不额外上移。顶部会话标题以屏幕中心对齐，不随左右按钮数量偏移。思考快捷胶囊收起时仍是文字；展开时箭头出现在右侧，不把文字中心挤歪。工作区的标题第一行与主按钮对齐，说明文字在下一行。

### 设置：LobeHub 式工作区

桌面采用 [LobeHub 设置工作区](https://github.com/lobehub/lobehub/tree/main/src/features/WorkspaceSetting) 的紧凑页头、可收起的分组导航和宽内容栏。手机采用逐项进入的平铺目录：图标、名称和箭头，组与组之间才加分隔。搜索固定在顶部，返回可恢复搜索和焦点。

详情使用 [Lobe UI 的填充表单](https://ui.lobehub.com/components/form) 作为视觉参照：一组设置共用一个容器，标签与控件对齐，不给每行单独套卡。继续使用 Socrates 的主题令牌、表单组件和保存规则；不引入第二套组件，也不拷贝 LobeHub 应用源码或品牌标志。

控件沿用 [Lobe UI 的圆角分级](https://ui.lobehub.com/design-tokens)：小按钮 6px，输入和选择器 8px，分组容器和浮层 12px。只有开关滑块保留胶囊；分段选择用方圆底板与选中块。弹出的选项菜单保留与触发器对齐的右边缘；错误、禁用与键盘焦点沿用 Socrates 的语义令牌，窄屏点击目标仍保持 44px。

设置密度：桌面分组间距 24px、常规表单行最低 48px；手机分组间距 20px、表单行最低 52px，目录点击行仍至少 44px。行高是下限，说明和长标签可换行撑高；纵向堆叠的控件保留独立间距。行分隔线与文字列对齐，设置内预览与普通分组统一 12px 圆角，不改变对话气泡或开关的形状。
