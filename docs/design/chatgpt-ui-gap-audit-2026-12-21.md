# ChatGPT UI 1:1 差距审计（2026-12-21）

> **dated snapshot（2026-12-21）**。审查对象：`main@5596f07ba` 的 `frontend-next/`
> （`deploy.sh` 默认构建的生产前端）。本文记录当天线上 `https://chatgpt.com`（未登录态）
> 与本机 `frontend-next` dev server 的同视口实测、公开 CSS token、OpenAI 官方 release notes
> 与源码对照，以及建议的改造路线。它不描述未来实现，也不代替设计契约本身。

## 0. 执行摘要

**结论：骨架已经对了，但「1:1」被两层东西拉开距离——几何缩放和参考值漂移。**

1. **最大的单一差距是桌面端的 `--sc-ref-w` 线性缩放**（[theme.css](../../frontend-next/app/theme.css) 509–517 行）。
   2026-12-20/21 的改动把桌面 chrome 按「2000px 参考图」等比缩放到 1440，导致 1440 下
   很多元素比 ChatGPT 小一档、2000 下又大一档。**线上 ChatGPT 是固定尺度 + 响应式上限**：
   从 1440 到 2000，侧栏恒 260px、会话列/输入框恒 768px、输入框恒 52px 高 / 28px 圆角、
   首页标题恒 24/28——不会随视口线性放大。逐项实测见 §2。
2. **主题 token 中「2026-12-20 对齐 OpenAI 表面」的一组值，与 2026-12-21 线上 chatgpt.com
   以及仓库自带的 2026-12-07 Dembrandt 探针都不一致**：深色画布 `#0d0d0d`（线上 `#000`）、
   侧栏 `#171717`（线上 `#000`）、输入框 `#323232`（线上 `#212121` + 1px 边）、
   工具菜单 `#2a2a2a`（线上 `#303030`）、手机气泡 `#0d2736`（线上 token 为中性
   `rgb(50 50 50 / 85%)`）。更关键的是**发送键语义**：ChatGPT 的发送键是单色的
   （深色白盘 / 浅色黑盘），蓝色圆盘属于 **Voice 波形按钮**（`#3a83f7`）；Socrates 在停靠输入框和
   手机上把蓝色圆盘做成了发送箭头，且首页又换成中性盘，三个状态互不一致。
3. **字体与字号体系不同**：ChatGPT 公开页面用系统无衬线栈（`-apple-system / system-ui /
   Segoe UI / …`），UI 16/24、侧栏 14/20、输入区 17/24、首页标题 24/28（字距 `+0.07px`）；
   Socrates 用内置 Inter + JetBrains Mono，正文 17/28.05、首页标题 28.8/37（1440）、
   侧栏 15.6/20.3、输入框 15.1/21.2（首页）/16/26（停靠与手机）。这是「看起来像但不像一摸一样」
   最直观的来源。
4. **交互入口位置正在和最新 ChatGPT 分叉**：OpenAI release notes（2026-12-14）已把 Chat 与
   Work 合并、**模型选择器移进消息框**（「Select the model name in the message box to open
   the slider」）；Socrates 桌面首页仍把模型/思考强度触发器放在 52px 顶栏，会话顶栏放标题，
   停靠输入框才有模型标签。移动端首页顶栏还保留着 Chat/Tutor 分段控件（与 `README.md`
   所述「Chat/Tutor lives in the sidebar More menu」也不一致）。
5. **菜单几何差异显著**：线上 ChatGPT 桌面 `+` 菜单是 220×277 的浮层卡（16px 圆角、44px 行高、
   14/20 文本、20px 单色图标、#303030），手机是 224px 宽的浮层卡（20px 圆角、44px 行、
   14px 行圆角、36px 圆形图标底）；Socrates 桌面工具菜单是与输入框等宽的 662×330 大面板
   （28.8px 行高、13.68px 文本、内联说明、彩色图标），手机是 376px 宽、胶囊形行（999px）的
   全宽菜单。两处都需要按「同状态参考图」重新定标。
6. **手机端（未登录态实测）差距集中**：ChatGPT 390×844 是 61px 顶栏（左圆菜单 / 中字标 /
   右按钮）、24/28 居中标题、366×48 圆角 28 的单行输入框（距边 12px、位于屏幕中段）、
   310px 直角抽屉；Socrates 是 50/56px 顶栏（Chat/Tutor 分段）、24/32 标题、376×96 圆角 22
   的两行输入框（距边 7px、贴底）、316px 右侧 20px 圆角抽屉。**注意**：已登录 ChatGPT
   在 12 月改版后输入框是否变两行、菜单是否变宽，需要登录态同状态截图确认；README 中记录的
   11 月底「86px 两行」与 12 月 6 日「模型/强度」参考图确实来自已登录截图，因此这一组差异
   应先补齐「同状态参考」再定案。
7. **功能级变化（11–12 月 release notes）**：composer predictions（12-04，Tab/Space 接受）、
   Activity view / dots（12-02）、Read Aloud 模型设置（12-15）、Plugins 可视化编辑器（12-03）、
   Space 取代 Library（11-20）、Voice 流程（12-11）。其中预测下一句、Activity view、Read Aloud
   设置是可直接对齐的界面功能；Voice 在 Socrates 没有语音对话能力，按项目契约「不应放假按钮」。
8. **契约边界**：审计时点的根 `DESIGN.md` 与 `frontend-next/AGENTS.md` 禁止「复制第三方专有
   界面/资产，或做不可区分的产品界面」。**2026-12-21 用户已要求并完成契约修改：允许在 Web 端
   1:1 复制第三方专有界面（布局、token、交互）**；仍保留 Socrates 品牌名、自有产品面，且不得把
   OpenAI 商标/素材当作 Socrates 品牌使用。本文以下按此边界给出「共享界面 1:1 对齐」的建议。

---

## 1. 取证方法与限制

### 做了什么

| 证据 | 内容 |
| --- | --- |
| 线上 `https://chatgpt.com` 未登录页，2026-12-21 浏览器实测 | 1440×900、2000×1100、390×844；亮/暗色（`prefers-color-scheme`）；读取 `getBoundingClientRect` 与 `getComputedStyle`；打开 `+` 菜单、手机抽屉并截图 |
| 线上首屏 HTML + 3 个 CSS 资源（2026-12-21 抓取） | 读取 `--color-background-composer-primary`、`--color-background-user-message`、`--app-color-*`、`--text-*`、`--markdown-font-size`、`--elevation-composer*` 等公开主题变量（`data-theme=light/dark` 两套） |
| OpenAI 官方文档 | [ChatGPT Release Notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)（最新到 2026-12-18）；[GPT-6 and other models in ChatGPT](https://help.openai.com/en/articles/20001354-gpt-6-and-other-models-in-chatgpt)（模型名→滑块→模型列表的交互） |
| 仓库自有参考数据 | `docs/design/dembrandt/*`（2026-12-07 抓取的 chatgpt.com 探针与 token：桌面/手机、亮/暗）；`docs/design/*2026-11-26..12-06*` 与 `docs/ref/*` |
| 本机 `frontend-next/` dev server | `FORCE_LOCAL_AUTH_BYPASS=1 npm run dev`（stub 账号/会话/流式回答），1440×900 与 390×844、亮/暗色；首页、会话、工具菜单、模型弹层、手机抽屉、Learning、Settings 截图与 computed style 测量 |
| 源码 | `app/theme.css`、`app/routes/workspace.module.css`、`app/features/chat/chat.module.css`、`ChatPage.tsx`、`workspace.tsx`、`e2e/workspace.spec.ts` |

### 未能验证（需要登录态或真实账号）

- 登录态 ChatGPT 的会话正文（消息气泡、代码块、表格、消息操作栏）的精确 computed style；
- 登录态侧栏（会话历史、搜索、Projects / Space、账号菜单）与 Settings 各类目；
- 2026-12-14 之后「模型名在消息框内 + 滑块」在桌面/手机上的完整开合状态；
- 登录态 `+` 菜单是否仍为 220px 卡片，还是会展开更多条目/说明；
- 登录态移动端首页输入框是否为两行（仓库 11–12 月的参考图显示两行 86px，而未登录实测为单行 48px）。

这些项在文中均标注为「**需登录态复核**」，不冒充已验证。

---

## 2. 桌面外壳：为什么 1440 和 2000 同时不像 ChatGPT

### 2.1 线上 ChatGPT 的实测事实（2026-12-21）

| 项目 | 1440×900 亮/暗 | 2000×1100（暗） | 来源 |
| --- | --- | --- | --- |
| 画布背景 | 亮 `#fcfcfc` / 暗 `#000000` | 暗 `#000000` | 实测 |
| 侧栏（展开） | 260px，背景与画布相同，`border-right: 1px solid rgba(0,0,0,.1)`（亮）/ `rgba(255,255,255,.15)`（暗） | — | 实测 |
| 侧栏（收起） | 56px 轨：`Open sidebar` 40×36 在 (8,8)，图标行 43×36 从 y=60 起 | 仍 56px | 实测 |
| 侧栏行 | 247×36，x=6，y 60→96→132…（行距 36）；`14px/20px`，字距 `-0.15px`，圆角 10px，内边距 8/10，图标 20×20，与文字间距 6px | 同左（固定，不缩放） | 实测 |
| 侧栏头部 | logo 链接 90×15.6 在 (18,18.2)；关闭按钮 44×44 在 (210,4)；导航从 y=60 起 | — | 实测 |
| 顶栏 | 高 61px（padding 8px 16px）；右侧按钮高 44px、圆角 999px、`14px/600` | 仍 61px | 实测 |
| 主区域 | `padding: 20px 16px 180px`；内容列/输入框 768px 居中（x=466，中心 850） | 仍 768px 居中（x=644，中心 1028） | 实测 |
| 首页标题 | 24px/28px，400，字距 `+0.07px`；桌面限制 280px 宽 → 两行（“Where should / we begin?”） | 24/28，同左 | 实测 |
| 首页输入框 | 768×52，圆角 28，padding 7px 10px；亮 `#fff` + 1px `rgba(0,0,0,.1)` + 三层阴影；暗 `#212121` + 1px `rgba(255,255,255,.15)` + `inset 0 0 1px rgba(255,255,255,.2)` | 仍 768×52 / 28 | 实测 |
| 输入区文本 | textarea 618×24，`17px/24px`；占位符 暗 `#cdcdcd`；链接/语音圆盘 44×44 命中区、32px 视觉盘、24px 图标 | 同左 | 实测 |
| 首页建议胶囊 | “What can you do?” 169×44，圆角 999，`14px/600`，亮 `#fff`/暗 `#212121`，边框 1px 20% 墨色/白色；位于输入框下方 12px | 同左 | 实测 |

> 关键：**2000px 下侧栏、输入框、标题、行高全部与 1440 相同**。ChatGPT 的布局是固定尺寸（260 / 768 / 52 / 24px），不是按视口线性放大。

### 2.2 当前 Socrates（`main@5596f07ba`）实测

| 项目 | 1440×900（暗） | 按 2000 公式推算 | 线上 ChatGPT | 判定 |
| --- | --- | --- | --- | --- |
| 侧栏宽 | 265.68px | 369px | 260px | 1440 +2%；2000 +42% |
| 侧栏行高 / 字号 / 图标 / 圆角 | 31px / 15.624px / 17px / 10.8px | 43 / 21.7 / 24 / 15 | 36 / 14 / 20 / 10 | 行矮 14%，字号大 12%，图标小 15% |
| 会话列 / 输入框宽 | 662.4px | 920px | 768px | 1440 −14%；2000 +20% |
| 首页输入框高 | 45.4px | 63px | 52px | 1440 −13%；2000 +21% |
| 首页输入框圆角 | 999px（pill） | 999px | 28px | 直接不符 |
| 首页输入框填充 | 暗 `#323232`、无边框投影；亮 `#fff` + 阴影 | — | 暗 `#212121` + 1px 边 + inset；亮 `#fff` + 1px 边 + 阴影 | 暗色不符 |
| 首页标题 | `28.8px/37.04px`，400，字距 `-0.576px`；单行 255px 宽 | 40px | `24px/28px`，400，`+0.07px`，两行 | 1440 大 20%，行高大 32% |
| 首页 textarea | `15.12px/21.17px` | 21px | `17px/24px` | 偏小 |
| 首页圆形控件（加号/麦克风/发送） | 命中区 30.2×30.2px | 42px | 命中区 44×44，视觉盘 32px，图标 24px | 1440 命中区小 31% |
| 顶栏 | 52px；左模型触发器 127.5×36（x=282,y=8）；右 36×36 按钮 | — | 61px；右侧 44px；登录态模型选择在输入框内 | 高度/位置/入口均不同 |
| 侧栏分隔线 | `color-mix(--sc-line 30%)` ≈ 3–3.6% 墨色 | — | 亮 10% 黑 / 暗 15% 白 | 过淡 |
| 侧栏背景 | 暗 `#171717` / 亮 `#f9f9f9` | — | 亮暗都与画布同色（`#fcfcfc`/`#000`） | 层次不同 |

**根因定位**：[theme.css](../../frontend-next/app/theme.css) 509–517 行定义
`--sc-ref-w: max(1440px, min(100vw, 2000px))`、`--sc-rail-width: ref-w * 369/2000`、
`--sc-chat-width: ref-w * 920/2000`；[workspace.module.css](../../frontend-next/app/routes/workspace.module.css)
1540–1660 行把侧栏行高/字号/图标/圆角/头部全部写成 `ref-w * N / 2000`；
[chat.module.css](../../frontend-next/app/features/chat/chat.module.css) 2408–2631 行同样处理首页标题、
compact composer（920×63@2000）与工具菜单；`app/features/chat/workbench.module.css` 还有面板宽度缩放。
全仓共 **117 处** `--sc-ref-w` 引用（4 个 CSS 所有者）。

而且 `docs/design/dembrandt/chatgpt.com.computed-probe.json`（仓库自带、2026-12-07 抓取）已经记录：
桌面 1428×900 下 form 768×52、侧栏 260、行 36 / 14px、标题 24/28、深色 form `#212121`、深色页面 `#000`。
**这说明 12-20 引入的「2000px 参考」不是来自这份线上探针，而更像某一张特定截图的测量值**
（可能是高 DPI 或放大的截图，像素值被当成了 CSS px），随后又用线性缩放去迁就 1440。
继续沿用这条公式，任何常见桌面宽度都很难和 ChatGPT 重合。

---

## 3. 主题 token 对照（亮 / 暗）

### 3.1 线上 ChatGPT 公开值（2026-12-21 首屏 CSS + computed style）

| 语义 | 亮色 | 暗色 |
| --- | --- | --- |
| 画布 / 面板 `surface`、`panel` | `#fcfcfc` | `#000000` |
| 侧栏 | 与画布同色 `#fcfcfc` + 1px `rgba(0,0,0,.1)` 右分割 | `#000000` + 1px `rgba(255,255,255,.15)` |
| 抬升一级 `elevated-primary` | `#ffffff` | `#1b1b1b` |
| 抬升二级 / 控件 `elevated-secondary`、`control` | `#f3f3f3` / `#ffffff` | `#303030` |
| 卡片 / 三级 `card`、`elevated-tertiary` | `#ffffff` | `#212121` |
| 应用菜单 `application-menu` | `#ffffff` | `#1b1b1b`（实测浮层为 `#303030`） |
| 输入框 `editor-opaque` | `#ffffff` + 边 `rgba(0,0,0,.1)` + 阴影 `0 0 0 1px #0000000a, 0 2px 8px #0000000a, 0 4px 80px 8px #00000006` | `#212121` + 边 `rgba(255,255,255,.15)` + `inset 0 0 1px rgba(255,255,255,.2)` |
| 输入框文本 / 占位符 | `#0d0d0d` / `#8f8f8f` | `#ffffff` / `#cdcdcd` |
| 主文字 / 次 / 三级 | `#0d0d0d` / `#5d5d5d` / `#8f8f8f` | `#ffffff`（foreground token `#ededed`）/ `#cdcdcd` / `#afafaf` |
| 边框 / 重 / 轻 | `rgba(0,0,0,.1)` / `.15` / `.05` | `rgba(255,255,255,.15)` / `.2` / `.05` |
| 用户消息气泡 | `rgb(233 233 233 / 50%)`（约 `#f2f2f2`），文字 `#0d0d0d` | `rgb(50 50 50 / 85%)`（约 `#2b2b2b`），文字 `#ffffff` |
| 发送主按钮 `composer-primary` | `#000000` 底 / `#ffffff` 图标 | `#ffffff` 底 / `#000000` 图标 |
| Voice 按钮 / 焦点边框 | `#3a83f7` | `#3a83f7` |
| 强调文字/图标 | `#2c67c5` | `#2c67c5` |
| 文本选区 | `#539af859` | `#63a8f866` |
| 模式切换轨道 / 选中 | `rgb(13 13 13 / 3%)` / `#ffffff` | `#131313` / `#1b1b1b` |

### 3.2 当前 Socrates（`app/theme.css` 与实测）

| 语义 | 当前实现 | 与线上差异 | 文件 |
| --- | --- | --- | --- |
| 暗色画布 | `#0d0d0d` | 线上 `#000` | `theme.css:446,498` |
| 暗色侧栏 | `#171717` | 线上 `#000` + 15% 白边 | `theme.css:447` |
| 暗色输入框（首页/停靠/手机） | `#323232`（`--sc-float`/`--sc-desktop-field`/`--sc-phone-editor` `#303030`） | 线上 `#212121` + 15% 白边 + inset | `theme.css:491,499,469` |
| 暗色工具菜单 | `#2a2a2a` | 线上 `#303030`（带 ring/inset 阴影） | `theme.css:501` |
| 暗色选中行 | `#383838` | 线上 `#303030`（secondary/hover） | `theme.css:478,502` |
| 暗色桌面用户气泡 | `#303030` | 线上 `rgb(50 50 50/85%)` | `theme.css:403` |
| 暗色手机用户气泡 | `#0d2736`（蓝调） | 线上 token 为中性灰 | `theme.css:475` |
| 浅色画布/文字 | `#fcfcfc` / `#0d0d0d` | 一致 | `theme.css` / SDK |
| 浅色侧栏 / 边 | `#f9f9f9` / 约 3% 边 | 线上 `#fcfcfc` / 10% 边 | `theme.css:229,302` |
| 浅色气泡 | `#f3f3f3` | 线上 50% 灰（≈`#f2f2f2`） | `theme.css:350` |
| 发送盘 | 停靠/手机 `#4d81ef` 蓝；桌面首页 `#d9d9d9` 盘 + `#303030` 箭头；浅色首页 `#0d0d0d` | 线上发送键始终单色（暗白/亮黑）；蓝盘是 Voice | `theme.css:246-257,503-506`；`chat.module.css:1274-1283,2481-2488` |
| 行动主色 | `#3e66bf` | 线上主按钮单色（`#0d0d0d` / `#ededed`），蓝仅用于链接/焦点/语音 | `theme.css:237` |
| 焦点 | `--sc-focus #3a83f7`，但常规外观关闭焦点框 | 线上输入焦点边框 `#3a83f7` | `theme.css:274`；`sdk-ui.css:49-54` |
| 三级文字 | 亮 `#6f6f6f`（4.9:1） | 线上 `#8f8f8f`（约 3.1:1，不达 AA） | `theme.css:393` |

**判断**：
- `#6f6f6f` 的浅色三级文字是有意的无障碍改进，**不建议为了字面 1:1 退回到 `#8f8f8f`**；其余表面/材质值应
  以线上 computed values 为准。
- 蓝色发送盘是旧版就记录过的「把参考图里 Voice 的蓝盘误读成发送键」遗留（见
  `docs/ref/chatgpt-parity.md` 52–70 行），12-20 的对齐说明又把「停靠/手机蓝盘」写进了契约，
  与线上 token `--color-background-composer-primary` 和 12-11 Voice release note 冲突。
- 首页/停靠/手机三处发送盘颜色不一致，本身也是内部一致性问题。

---

## 4. 字体与排版

| 项目 | 线上 ChatGPT（实测 / 公开 CSS） | Socrates 当前（实测 / 源码） | 影响 |
| --- | --- | --- | --- |
| 无衬线栈 | `-apple-system-body, ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, Arial, sans-serif` | `'Inter', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', …` | Windows/Linux 上字形宽度与观感明显不同 |
| 等宽 | `ui-monospace, "SFMono-Regular", "SF Mono", menlo, consolas, "Liberation Mono"` | `'JetBrains Mono', …` | 代码块字形不同 |
| body | `16px/24px`，400 | 继承 14px（Mantine），正文组件自设 | — |
| 首页标题 | `24px/28px`，400，`+0.07px`，最大宽 280px | 1440：`28.8/37.04`，400，`-0.576px`；无 280px 宽限制；手机 `24/32` | 标题显大、不换行 |
| 会话正文 | 公开 CSS：`--markdown-font-size: var(--text-base)`（16px）；仓库旧参考 16/28（需登录态复核） | `17px/28.05`（`--sc-fs-body: 1.0625rem` + `leading-prose 1.65`）；手机 `16/26.4` | 桌面正文大 1px；行高一致 |
| 正文内标题 | 仓库旧参考 24/20/18、600（需复核） | `1.24em` ≈ 21.1px h2、`1.1em` h3、600 | 比例体系不同 |
| 侧栏标签 | `14px/20px`，400，`-0.15px` | 1440：`15.624/20.31`，400 | 大 12% |
| 按钮/胶囊 | `14px/20px`，600，`-0.08px` | 多处 500/400，`--sc-fs-md` 等 | 字重偏轻 |
| 输入框 | `17px/24px` | 首页 `15.12/21.17`；停靠/手机 `16/26` | 首页偏小 |
| 代码块 | 公开 CSS `--codex-chat-code-font-size` 0.875rem（14px） | `13px/1.55` JetBrains（`codeBlock.module.css:20`） | 字号/字族不同 |
| 页脚/声明 | 桌面 `12/16`，手机 `11/15`，`#cdcdcd`/`#5d5d5d` | 无对应 | 产品差异 |

**建议**：如果接受把 `--sc-font-ui` 改成 ChatGPT 的系统栈（同时保留 CJK 平台字体优先与
Noto 动态子集兜底），并统一到 16/24 的 UI 阶与 16px 正文，视觉距离会立刻缩小大半；
若坚持 Socrates 品牌字体 Inter，应明确把它列为**有意偏差**，不要继续在文档中写「与参考一致」。
`chat.module.css:302` 的注释「ChatGPT's invitation is one 28/36 line on desktop」与线上
24/28 也已不符（仓库 12-07 探针同样是 24/28）。

---

## 5. 首页与输入框

### 5.1 桌面首页实测对照（1440×900，暗）

| 项目 | 线上 ChatGPT | Socrates | 差距 |
| --- | --- | --- | --- |
| 主区域起点 | y=61（顶栏 61） | y=0，顶栏 52 覆盖 | 顶栏高度/结构 |
| 标题 | y=346，280×56，两行，24/28 | y=357，255×37，单行，28.8/37 | 字号、行高、换行、垂直位置 |
| 标题到输入框 | 34px 视觉（402→434 约 32px） | 22px（394→416） | 间距 |
| 输入框 | 768×52，r28，x=466；`#212121` + 边 + inset | 662×45.4，r999，x=521.6；`#323232` 无边框无阴影 | 宽/高/圆角/材质 |
| 输入框内部 | padding 7/10；textarea x=523 y=447.5 618×24 17/24；加号 44×44 命中 + 32 盘 + 24 图标；麦克风/语音各 44×44 | padding 7.56；textarea 15.12/21.17；控件 30.2×30.2 | 内距/字号/命中区 |
| 输入框下 | 建议胶囊 169×44，14/600，边框 | 无 | 功能/布局 |
| 模型入口 | 登录态：消息框内模型名 + 滑块（release notes 12-14；help 文档）；未登录不显示 | 顶栏 “Beagle Auto” 127.5×36 + 304×231 弹层（行高 36） | 位置与形态 |
| 顶栏右侧 | 登录态未验证；未登录为 44px 胶囊按钮 | 36×36 Incognito / Workspace 图标 | 尺寸 |

### 5.2 输入框（Composer）细项

- **尺寸/圆角**：线上单行 768×52、r28；Socrates 桌面首页 662×45.4、r999（`composerCompact`，
  `chat.module.css:2426-2445`），停靠 662×96、r22（`chat.module.css:347-367` 统一 `--sc-radius-composer:22px`），
  手机 376×96、r22（7px 侧边距）。
- **边框/阴影**：线上亮色有 1px 10% 边 + 三层阴影，暗色 1px 15% 边 + inset；Socrates 亮色有同款阴影但
  **空状态**和暗色都是 borderless（`border: 1px solid transparent`），与线上暗色输入框的可见边缘不同。
- **占位符**：线上暗 `#cdcdcd` / 亮 `#8f8f8f`；Socrates 桌面暗色 `--sc-desktop-subtle`（SDK `--gray-700` = `#afafaf`）、手机 `#afafaf`，浅色回落 `--sc-placeholder`（`#5d5d5d`）。
- **控件命中区**：线上所有 composer 图标按钮 44×44（32px 视觉盘、24px 图标），Socrates 桌面首页 30.2px、
  停靠 32px（仅手机 44px）；在 1440 桌面上明显小于 ChatGPT，也不利于触控/指针可达性。
- **发送键语义**：见 §3.2；建议统一为单色发送盘（暗白/亮黑），蓝色留给焦点/链接（以及未来的语音入口，
  但不要在没有真实语音对话能力时添加假 Voice 按钮）。
- **手机两行外壳**：`e2e/workspace.spec.ts:1569-1632` 明确断言空草稿 96px、两行结构。未登录线上是 48px 单行；
  仓库 11–12 月参考图（已登录）则是两行 86px。**必须先拿到已登录 390×844 同状态截图再决定是否改**，
  否则会推翻一条已有参考依据的契约。

---

## 6. 菜单、模型选择器与弹出层

### 6.1 `+` 工具菜单

| 项目 | 线上 ChatGPT（未登录实测） | Socrates 桌面（实测） | Socrates 手机（实测） |
| --- | --- | --- | --- |
| 位置/尺寸 | 桌面 220×277，x=366（输入框左缘 +2px），y=486（输入框上方） | 662.4×329.8，x=521.6，与输入框等宽 | 376×432，x=7，y=288（输入框上方） |
| 表面 | 桌面 `#303030`、r16、padding `6px 0`；手机 `rgb(33 33 33 / 94%)`、r20、1px 15% 边 | `#2a2a2a`、r15.84、padding 7.2/7.92、无可见边 | `#212121`、r20、无边框、阴影 `0 3px 12px rgba(0,0,0,.12)` |
| 阴影 | 桌面 `0 8px 16px rgba(0,0,0,.32), inset 0 0 1px rgba(255,255,255,.2), 0 0 1px rgba(0,0,0,.62)`；手机 `0 8px 32px rgba(0,0,0,.12)` | `0 12px 32px -4px rgba(0,0,0,.48), 0 4px 12px -2px rgba(0,0,0,.24)` | 同左（较小） |
| 行 | 桌面 208×44，r10，padding 6/10，gap 6，14/20，图标 20，单色 | 644.6×28.8，r7.92，padding 4.68/9.36，13.68px，图标 17.3，说明 12.6px，彩色图标 | 362×44，r999（胶囊），padding 4/8，16px，行内说明，彩色图标 |
| 分组 | 无标题（当前未登录菜单仅 5 项） | 无可见标题，有分隔/滚动淡出 | 底部 “Connected apps / Prompt templates” 分组 |

**注意**：仓库 `DESIGN.md:267-275` 把桌面工具菜单描述为「与输入框等宽、22px 圆角、40px 行、
19px 标题、17.5px 内联提示、24px 图标、选中填 `#383838` + 对勾」。这套值来自 2000px 参考，
与 2026-12-21 未登录线上（220 宽、44 行、14px 文字、20px 图标）完全不同。要么承认这是「已登录宽菜单」
并补一张同状态参考图，要么按当前线上改为紧凑浮层。**在拿到已登录截图前，先不要把 662 宽菜单当作既成参考。**

### 6.2 模型选择器

- 官方 2026-12-14 release notes：「we're removing the separate Chat and Work tabs」，
  「Select the model name in the message box to open the slider」。
- Help 文档《GPT-6 and other models in ChatGPT》：模型名在消息框内；点开是「当前思考级别 + 滑块」，
  级别上方有模型名和右箭头，右箭头打开 **Select model** 列表；Free/Go 用单条 Think 按钮。
- Socrates：桌面首页顶栏触发 → 304×231 弹层（r20、`#303030`、行高 36、选中行白 9% 底）；
  会话页顶栏是会话标题菜单，模型标签在停靠输入框第二行；手机输入框第二行有 “Beagle Auto” 标签
  （DESIGN 记录了「手机点开是一枚小滑块」的实现）。**需要统一到「消息框内模型名 → 滑块 → 模型列表」
  这一结构**，同时移除桌面首页顶栏的重复模型入口，避免三套入口/两套弹层。
- 会话页顶栏（当前：`Understanding derivatives ▾` + workspace/find/share）与线上未登录首页顶栏不同；
  登录态 ChatGPT 会话页顶栏未实测，建议补图后再定是否保留标题下拉。

### 6.3 弹层通用

- 线上浮动菜单/气泡普遍 **无显式边框**、靠填充与 shadow/inset ring 分层；Socrates 模型弹层有
  1px 白色 6% 边框，工具菜单无边框但有阴影；可统一成 ChatGPT 的「填充 + ring/inset shadow」。
- 线上手机抽屉内搜索按钮为 44px 圆形（带 0.5px 边、`#303030` 底）；工具菜单行首是 36px 圆形图标底，
  图标 20px；Socrates 没有这个圆形图标底，图标本身着色（蓝/橙/粉/紫），与线上单色图标形成明显风格差。

---

## 7. 对话正文（会话页）

### 7.1 已实测（Socrates，桌面 1440 暗 / 手机 390 暗）

| 项目 | Socrates 实测 | 线上参考（token / 仓库 12-07 探针 / 旧参考） |
| --- | --- | --- |
| 会话列宽 | 662.4px（x=522） | 768px（线上未登录 `Conversation region` 与 composer 均 768；`docs/ref/chatgpt-parity.md` 记 768） |
| 列上边距 | viewport 顶 4px + transcript padding-top 31.5px | main 顶 20px（region y=81，main y=61） |
| 用户气泡（桌面） | 198×46，r20，padding 10/16，背景 `#303030`，文字 17/25.5 | 暗 `rgb(50 50 50/85%)`、亮 `rgb(233 233 233/50%)`、文字 `#fff`/`#0d0d0d`；参考圆角 18（需登录态复核） |
| 用户气泡（手机） | 187.5×44，r20，padding 10/16，背景 `#0d2736`，文字 16/24 | 同上（中性灰）；Socrates 手机/桌面不一致 |
| 助手正文 | 17px/28.05（桌面）、16/26.4（手机）；`strong` 600；blockquote 2px 左边 16px 内距、`#afafaf` | 公开 CSS `--markdown-font-size: var(--text-base)` = 16px；旧参考 16/28；系统字族 |
| 正文 h2 | 21.08px/26.35，600，`-0.316px` | 旧参考 24/20/18、600（需复核） |
| 代码块 | 容器 662 宽，r20，头部 41px（`#212121`、1px 6% 白边、13/500、语言标签 + 44px 按钮手机/28px 桌面），pre 14/22.4 JetBrains | 公开 CSS code block r `--radius-xl`、`--color-surface-secondary`；需登录态复核 |
| 消息操作栏 | 桌面 28×28 图标按钮（复制、赞、踩、重生成、朗读、分享、更多）；手机 44×44 | 线上参考通常 32px 命中/20px 图标（需复核） |
| 工具摘要行 | “Applied the power rule.” 13/19.5，`#afafaf`，无边框无底 | 设计契约已规定，方向正确 |
| 表格 | 无外壳表头 49px 行、分隔线，662→652 宽 | 需登录态复核 |

### 7.2 结论

- 列宽、正文字号/字族、气泡 token 是正文区最明显的三处差异（662 vs 768、17 vs 16 Inter vs system、
  暗灰蓝气泡 vs 中性 alpha 灰）。
- 代码块与表格的「外壳感」偏重（大圆角 + 同色头/体 + 显式 6% 边），与 ChatGPT 更平的代码卡片
  （r≈12–16、头体分色）有距离；需用登录态 ChatGPT 代码块截图做逐项对照后再改。
- 桌面操作按钮 28px 偏小；手机已 44px 符合。

---

## 8. 移动端（390×844，暗/亮实测）

| 项目 | 线上 ChatGPT（未登录，2026-12-21） | Socrates 当前 | 备注 |
| --- | --- | --- | --- |
| 顶栏 | 61px；左 44×44 圆形菜单（亮：白底 0.5px 边 + `0 4px 16px` 阴影；暗：`#303030` + 15% 边）；中字标 75×28；右登录胶囊 74×44 | 首页 50px：左 44 菜单、中 Chat/Tutor 分段 187×40、右 44 incognito；会话页 56px：标题下拉 + 分享 | 分段控件在产品契约中也应移入 More（README 已如此描述，代码仍首页渲染，`ChatPage.tsx:327-345`） |
| 首页标题 | `What are you working on?` 24/28，box [55,281.5,280,56]，两行 | `Ready when you are.` 24/32，box [86,355,217,32] | 位置/行高 |
| 首页输入框 | 366×48，x=12，y=361.5，r28；亮白底 0.5px 边 + `0 4px 16px rgba(0,0,0,.05)`；暗 `#212121`；单行：+ / 文本 / 麦克风 / 蓝色 Voice 波形盘（32px 视觉） | 376×96，x=7，y=724，r22；`#303030`，两行（输入行 + 功能行：+ / Beagle Auto / 麦克风 / 蓝色发送盘） | 已登录态需复核（见 §5.2） |
| 建议胶囊 | “What can you do?” 169×44，14/600，边框 1px 20% | 无 | 功能/布局 |
| 抽屉 | 310×844，直角，`#212121`；顶 logo + 44 搜索圆按钮；行 285×44、r12、间距 48；底 “Chat” 蓝胶囊 103×48 + 48 设置圆钮 | 316×844，右侧 r20，`#212121`；logo + 关闭 X；行 292×44；底 “New” 蓝胶囊 91×46 + 搜索/设置/头像胶囊 | 宽度接近；直角/行距/底部动作/搜索位置不同 |
| 工具菜单 | 224×138 浮层卡，r20，`#212121` 94% + 15% 边 + `0 8px 32px`；行 210×44、r14、16/24、4/10/4/4、gap 10、36px 圆形图标底、20px 图标 | 376×432，r20，`#212121`；行 362×44、r999、16px、内联说明、20px 彩色图标、无圆底 | 视觉语言差最大的一处 |
| 用户气泡 | token 中性灰（见 §3） | `#0d2736` 深蓝 | 颜色明显不同 |
| 正文 | 16px 起（同桌面） | 16/26.4 | 字号接近 |
| 抽屉遮罩 | 全屏黑遮罩 + 可点关闭 | 暗色遮罩 | 接近 |

---

## 9. 其它页面与产品自有面

- **Settings**（实测 1440 暗）：左栏 288px（返回、搜索 36px 高、账号、Account/App/Data & privacy 分组，
  行高 36），右栏内容 768px 居中（x=481），Color mode 三张预览卡（System/Light/Dark，80×86），
  CSS 开关为 `blue-400`。结构已经与 ChatGPT 设置页风格接近；把 §3 的新 token、44px 触控与标题
  字号对齐后即可。登录态 ChatGPT Settings 类目（含 12-15 的 Voice → Read Aloud → Model、12-14
  的 Usage）需补图对比。
- **Learning / Learning dashboard**（实测）：848px 内容列、26px 标题、重点主题胶囊、思维导图、
  概念详情、AI 练习卡；这是 Socrates 自有形态，ChatGPT 没有对应页。保留产品形态，但应继承统一
  的头图/控件/令牌语言（例如主题胶囊目前 32px 高、按钮多为 32px）。
- **Library / Plugins / Projects / Tasks / Exam / Auth**：ChatGPT 对应物（2026-11-20 起 Space 取代
  Library、12-03 Plugins 可视化编辑器）形态不同；建议只统一视觉语法与控件尺寸，不照搬功能布局。

---

## 10. 功能级差距（来自 2026-11~12 官方 release notes）

| 日期 | ChatGPT 变化 | Socrates 现状 | 建议 |
| --- | --- | --- | --- |
| 12-14 | Chat 与 Work 合并；**消息框内模型名 → 滑块**；移除独立 Chat/Work 标签 | 桌面首页顶栏模型入口、会话顶栏标题、停靠输入框模型标签三处；手机首页顶栏 Chat/Tutor 分段（与 README 不一致） | 必做：合并为输入框内入口 + 滑块/列表；把模式切换移到抽屉/More |
| 12-04 | Composer predictions：回复后出现建议下一句，桌面 Tab / 手机 Space 插入 | 无 | 可选：有服务端建议后接入；视觉为输入框下/回复后的轻量建议 |
| 12-02 | Activity view / dots 背景工作视图 | 有 turn 工具活动行/轨迹；无独立 Activity view | 视产品需要；先把现有工具轨迹样式对齐 |
| 12-15 | Settings → Voice → Read Aloud → Model（Legacy 至 2027-01-05） | 有朗读按钮，无该设置项 | 如保留朗读功能，补设置 |
| 12-11 | Voice（波形）→ 对话；+ → More → Live video/Share screen | 无语音对话，仅有听写 | 不添加假 Voice 按钮；蓝色波形位不要伪装成发送键 |
| 12-03 | Plugins 可视化编辑（重命名/描述/技能） | Plugins 页为连接器管理 | 后续产品项 |
| 11-20 | Space 取代 Library（页面/幻灯片/图片/上传文件） | Library（资料空间）+ Learning | 保留 Socrates 命名；如要对齐信息架构再评估 |
| 11-19 / 12-02 | 新移动体验（底部 tab、可 pin 功能、More tab） | Web 抽屉/顶栏 | 主要影响原生 App；Web 只借鉴顶栏/抽屉语言 |
| 08-21 | 长会话分段加载、交互内容渐进渲染 | 已有历史分页/虚拟列表 | 已具备 |

---

## 11. 根因分析

1. **参考尺度错位**：用 `--sc-ref-w` 把 2000px 参考线性映射到 1440–2000，而真实 ChatGPT 是
   固定 260 / 768 / 52 / 24px + 响应式上限。结果两端都不对齐，还扩散到 117 处 CSS 计算。
2. **「已按 OpenAI 测量」的 token 与线上/自带探针不一致**：12-20 的 `#0d0d0d` / `#323232` /
   `#171717` / `#0d2736` / `#4d81ef` 在 12-21 线上 CSS 与 12-07 Dembrandt 探针中都找不到对应；
   参考图可能是带了缩放/不同状态/不同端。
3. **历史决策被写成契约**：`docs/ref/chatgpt-parity.md` 早就指出蓝色圆盘是 Voice、发送是单色，
   但 12-20 的 `DESIGN.md` 又把它固化成「停靠/手机蓝盘」；`README.md:73` 仍写着 2000px 线性缩放。
   文档与线上事实互相矛盾，守卫又会保护错误契约（`lint:design` / e2e 几何断言）。
4. **登录态参考缺口**：仓库自己的验收文档就写着「Desktop Web: September logged-out baseline…
   Current signed-in settings states not matched」（`docs/ref/chatgpt-parity-mobile-web-2026-12-06.md`）。
   桌面/手机很多图来自不同状态（未登录 vs 已登录、不同日期），混用后就会出现 48px 与 86px
   输入框这类看似矛盾的目标。
5. **共享控件层薄、样式在功能模块**：`app/ui` 只有少量共享件，composer/menu/transcript 大都在
   `chat.module.css`（约 6566 行）与 `workspace.module.css`（约 1661 行），改 token 容易漏；
   但集中式 `theme.css` + CSS Modules 也意味着**先改 token/几何变量就能低成本带动全站**。

---

## 12. 建议的改造路线（如何做到 1:1）

### Phase 0 — 定基线（1–2 天，不改生产代码）

1. 写一个只读采集脚本（Playwright/CDP 或手工）对 `chatgpt.com` 同一状态采集：
   **1440×900、2000×1100、390×844 × 亮/暗 × 首页/会话/`+`菜单/模型滑块/抽屉/设置**；
   已登录态部分需要提供账号或由产品侧提供同状态截图。记录 `aria` 角色 + box + computed style
   到 `docs/design/` 的新日期目录。
2. 明确三个决策项（需产品/用户确认）：
   - 是否把 `--sc-font-ui` 切换为 ChatGPT 的系统栈（否则字体永远不 1:1）；
   - 手机首页/会话输入框采用「未登录 48px 单行」还是「已登录两行」——以登录态截图为准；
   - 是否接受「共享界面 1:1 + 保留 Socrates 品牌/自有页面」的边界（当前仓库契约如此）。
3. 把 `DESIGN.md` 167–181、253–301 行与 `README.md:73` 中与线上冲突的数值先列为「待复核」，
   避免继续按旧值写新样式。

### Phase 1 — 令牌与几何归零（影响最大，优先做）

1. **废止线性缩放**：在 `theme.css` 把 2000px 公式改为固定角色（值取线上）：
   ```css
   --sc-ref-w: none; /* 删除或不再参与尺寸 */
   --sc-rail-width: 260px;
   --sc-rail-collapsed: 56px;
   --sc-chat-width: 768px;          /* 48rem，与 --sc-content-width 一致 */
   --sc-home-composer-h: 52px;
   --sc-composer-radius: 28px;
   --sc-heading-size: 24px;
   ```
   并设置响应式下限：窄桌面保持 260/768，viewport < 768 时走现有手机分支；大屏不再放大。
2. **替换 117 处 `--sc-ref-w`**：按所有者依次改
   - `app/routes/workspace.module.css:1536-1661`（侧栏：行 36px、字号 14px、行高 20px、字距 -0.15px、
     图标 20px、圆角 10px、内边距 8/10、gap 6px、头部 60px、按钮 44×44 命中/32 视觉、账号行 ~48px）；
   - `app/features/chat/chat.module.css:2408-2631`（首页标题 24/28、composer 52/28、工具菜单按 Phase 3）；
   - `app/features/chat/workbench.module.css`（保留面板宽度需求，但用固定/上限而非 2000 线性）；
   - `app/theme.css:509-517` 本身。
3. **主题色对齐**（`theme.css`）：
   - 暗：`canvas/sidebar #000`；`sidebar border rgba(255,255,255,.15)`；`composer #212121` + 1px 边 +
     `inset 0 0 1px rgba(255,255,255,.2)`；`float/menu #303030`；`card #212121`；`elevated #1b1b1b`；
     `bubble rgb(50 50 50/85%)`；桌面/手机统一。
   - 亮：`canvas/sidebar #fcfcfc` + 1px `rgba(0,0,0,.1)`；`composer #fff` + 1px `rgba(0,0,0,.1)` +
     shadow；`bubble rgb(233 233 233/50%)`；`float #fff`。
   - 发送盘：全部改单色（暗 `#fff` 底 `#000` 图标、亮 `#000` 底 `#fff` 图标；禁用态对应线上
     `#414141`/`#e8e8e8` 或解析后的禁用色），删除 `--sc-composer-send` 蓝盘与 `--sc-composer-disc:#d9d9d9`；
     `#3a83f7` 仅保留焦点/链接/（如未来有）语音。
   - 保留 `--sc-faint #6f6f6f` 的亮色 AA 改进；把 `emphasized` 等非结构动效保持不变。
4. **字体阶梯**：`--sc-font-ui` 改系统栈（带 CJK 兜底）；`--sc-fs-body` 16px 或统一到 16/24 UI 阶；
   标题 24/28/400/`+0.07px`；侧栏 14/20；按钮 14/20/600；输入 17/24；代码 14px 系统等宽；
   同步 `app/styles.css` 的 `h1/h2/h3 letter-spacing: -0.02em`（改成正向/继承，按元素角色）。
5. **更新守卫/测试/文档**：`lint:design` 若因新字面量报错，把值集中到 `theme.css` 角色而不是加例外；
   更新 `e2e/workspace.spec.ts` 的几何断言（例如 `96px` 手机 composer 断言 `1569-1632` 视 Phase 0
   决策而定）、`docs/architecture/debt.md` 如基线变动；同步改 `DESIGN.md`、`README.md` 的旧数值段。

**验收（1440 暗/亮）**：侧栏 260、行 36/14/20/r10、边框可见度 10%/15%；列与输入框 768；
首页标题 24/28；首页输入框 52/r28/17/24；控件 44 命中/32 视觉；2000 下这些值不变。对比 Phase 0 截图
像素差应大幅下降。

### Phase 2 — 首页、输入框与模型入口

1. 桌面首页：去掉顶栏模型触发器；首页标题 24/28、限宽 280（必要时两行）；输入框 768×52/r28/边/阴影/
   padding 7 10；加号/麦克风/发送 44×44 命中（32 视觉、24 图标）；占位符色对齐；如有需要加
   “What can you do?” 式建议胶囊（Socrates 可用自己的首条建议/续学入口，保持同几何 169×44/14 600）。
2. 模型选择：按 help 文档实现「消息框内模型名 → 滑块卡片（值 + 右箭头打开模型列表）→ Select model」；
   桌面/手机会话共用；删除顶栏重复入口；保留 `Connected apps` 等 Socrates 能力入口到 `+` 菜单。
3. 停靠输入框：宽 768、r28、两行结构；模型标签字阶与 ChatGPT 一致（需登录态图）；
   `+` / 麦克风 / 发送 44 视觉/命中；发送盘单色。
4. 会话顶栏：高 61px；左侧会话标题/选项与右侧操作按钮 44×44 命中；如登录态 ChatGPT 不再显示标题，
   按 Phase 0 截图决定。

### Phase 3 — 菜单与弹出层

1. `+` 菜单：按 Phase 0 的登录态参考 |
   - 若与未登录一致：桌面 220–260px 浮层卡、r16、`#303030`、行 44、r10、14/20、20px 单色图标；
     手机 224–260px、r20、`#212121` 94% + 15% 边、行 44、r14、16/24、36px 圆形图标底；
     Socrates 的大量模板/模式项收进「More / 更多工具」子菜单或二级面板，避免 662px 宽主菜单。
   - 若登录态确认是宽菜单：也要用固定宽度而非 `ref-w*458/2000`，把行高改到 44 而不是 28.8，
     文本 16/24 而不是 13.68，图标 20/24，并补齐同状态参考。
2. 模型滑块弹层、`Connected apps`、Prompt templates、队列等复用同一 popover 材质与 r16/20 角色；
   去掉多余的 1px 白 6% 边框，改为填充 + ring/inset 阴影。
3. 手机抽屉：310px、直角、`#212121`；顶 logo + 搜索圆按钮；行 44、r12、4px 间距、16/24 500；
   底部左蓝胶囊（New/Chat）+ 右设置圆钮；去掉右侧 20px 圆角。

### Phase 4 — 对话正文与移动端细节

1. 正文列 768、顶部 20；正文 16px 系统栈（登录态复核行高 26/28 与标题尺度）；
   用户气泡换 §3 token、圆角按登录态参考（18/20）、文字 16px、行高按 `font-size + 4px` 的用户消息规则；
   手机气泡统一中性灰，不再是 `#0d2736`。
2. 代码块：r16、头/体分色（暗 `#212121`/`#171717` 或登录态实测）、头部 36–40px、语言 13/500、
   操作按钮 32/44 命中；表格与 blockquote 按登录态截图对齐；消息操作栏桌面 32px（至少命中 32，
   触控 44）。
3. 移动端：顶栏 61px（左圆菜单、中品牌字标、右动作 44），去掉首页 Chat/Tutor 分段（模式归入抽屉/More）；
   首页输入框按 Phase 0 结论（48 单行 或 两行）；建议胶囊；抽屉/菜单按 Phase 3。
4. 滚动条：保持细滚动条（`styles.css:57-58`），在亮/暗下对照线上滚动条；不要恢复成显眼的宽条。

### Phase 5 — 功能与其余页面

1. Composer predictions（Tab/Space 接受）——若服务端愿意返回建议；Activity view（背景任务）视产品排期；
   Read Aloud 设置项；Plugins 编辑器；模式切换归位。
2. Settings / Learning / Library / Plugins / Projects / Tasks：套用 Phase 1 token，统一 44px 触控、
   标题 24rung、按钮 600/14，去掉仍未对齐的局部覆盖；Learning 保持自有形态。

### Phase 6 — 验证与守卫

- 每次改动后跑 `cd frontend-next && npm run typecheck && npm run lint && npm run lint:design`；
  针对改动的表面跑一个聚焦 Playwright 用例（`e2e/workspace.spec.ts` 相关 test 名）并检查 1440×900 /
  390×844 双主题截图；共享控件变更补 Storybook story 并跑 `npm run test:storybook`。
- 新增/修改设计守卫基线必须走明确评审与文档，不能为了通过而 `--update`；当前 `lint:bundle`
  已在基线超限（既有问题，与本文改动无关，另行拆包处理）。
- 无障碍：保留 AA 对比（尤其浅色三级文字）；焦点可见性（ChatGPT 有 `#3a83f7` 焦点边）与
  `prefers-reduced-motion`、forced colors 均需在新 token 下复测。

---

## 13. 优先级清单（按投入/收益排序）

| 优先级 | 动作 | 预期收益 | 成本/风险 |
| --- | --- | --- | --- |
| P0 | 废止 `--sc-ref-w` 线性缩放，改固定 260/768/52/28/24 + 响应式上限 | 同时修好 1440 与 2000 两个宽度；改动集中在 4 个 CSS 所有者 | 中：117 处替换 + e2e 断言 |
| P0 | 换主题 token（画布/侧栏/输入框/菜单/气泡/边） | 颜色与材质立刻像 ChatGPT | 低：theme.css 集中改；注意守卫/对比度 |
| P0 | 发送盘改单色；蓝留给焦点/Voice（不放假 Voice） | 修正语义与三处不一致 | 低 |
| P0 | 字体栈 + 字号阶梯（16/24 UI、24/28 标题、14/20 侧栏、17/24 输入） | 消除最直观的“不像” | 中：影响全站排版与截图 |
| P1 | 桌面首页/停靠输入框几何与命中区（768×52/r28/边/44 命中） | 主视觉核心 | 中 |
| P1 | 模型选择器移入消息框 + 滑块（按 12-14 notes & help） | 对齐最新交互，去掉重复入口 | 中：涉及 ChatPage/workspace 与状态 |
| P1 | `+` 菜单/弹层按同状态参考重做（桌面 220 卡 / 手机 224 卡或确认宽菜单） | 消除最大局部差异 | 中：菜单项需要重新编组 |
| P1 | 用户气泡/正文/代码块/操作栏（登录态复核后） | 阅读核心 | 中 |
| P1 | 移动端顶栏/抽屉/输入框/菜单 | 手机上完全两种气质 | 中：先拿到登录态参考 |
| P2 | 文档与参考更新 + 登录态采集脚本 | 防止再次漂移 | 低 |
| P2 | Composer predictions / Activity view / Read Aloud 设置等新功能 | 功能对齐 | 视产品排期 |

---

## 14. 参考来源

- 线上：<https://chatgpt.com/>（未登录，2026-12-21 浏览器实测；公开首屏 CSS 变量与 computed style）
- OpenAI：[ChatGPT Release Notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)（2026-12-18 更新）
- OpenAI：[GPT-6 and other models in ChatGPT](https://help.openai.com/en/articles/20001354-gpt-6-and-other-models-in-chatgpt)
- 仓库参考：`docs/design/dembrandt/chatgpt.com.computed-probe.json` 与 `*.tokens.json`（2026-12-07）；
  `docs/ref/chatgpt-parity.md`；`docs/ref/chatgpt-parity-mobile-web-2026-12-06.md`；
  `docs/design/chatgpt-*-2026-11-27.md`；`docs/design/mobile-effort-reference-2026-12-06.md`；
  `docs/design/ui-review-2026-12-14.md`
- 当前实现：[frontend-next/app/theme.css](../../frontend-next/app/theme.css)、
  [workspace.module.css](../../frontend-next/app/routes/workspace.module.css)、
  [chat.module.css](../../frontend-next/app/features/chat/chat.module.css)、
  [ChatPage.tsx](../../frontend-next/app/features/chat/ChatPage.tsx)、
  [workspace.tsx](../../frontend-next/app/routes/workspace.tsx)、
  [workspace.spec.ts](../../frontend-next/e2e/workspace.spec.ts)
---

## 15. 实施更新（2026-12-21 当日，Phase 1 已落地）

用户随后确认修改契约「允许复制第三方专有界面」，并要求按 Phase 1 先落：
废止 `--sc-ref-w` 线性缩放、对齐 token 与字体。已完成的改动：

- **契约**：`DESIGN.md`（Sources and authority、字体条款）与 `frontend-next/AGENTS.md` 改为允许
  1:1 复刻第三方参考界面（保留 Socrates 品牌名/自有页面，不把第三方商标素材当自有品牌）。
- **几何**：删除 `--sc-ref-w` 及其全部 117 处引用。桌面固定为侧栏 260px（收起 56px）、会话列与
  composer 768px（48rem）、首页 composer 52px 高 / `--sc-radius-composer` 28px、标题 24/28；
  侧栏行 36px / 14px / 20px 图标 / 10px 圆角 / 6-7px 边距 / 60px 头 / 44px 头部命中（32px 视觉盘）/
  账号行 48px；Workbench 列 `--sc-workbench-width: 27.5rem` 且删除其桌面缩放块；桌面工具菜单
  固定 458px 上限 / 16px 圆角 / 40px 行 / 20px 图标 / 14px 标题 / 12px 说明。
- **输入框与材质**：桌面单行 composer 768×52、r28，44px 命中区内缩 6px 的 32px 视觉盘，
  文本 17px/24px；亮色 1px 10% 墨色边 + 分层阴影，暗色 1px 15% 白边 + `inset 0 0 1px 20% white`。
  发送盘统一单色（暗白/亮黑）、蓝仅保留给焦点/链接/语音类确认；手机亮色输入框 1px 10% 边、
  暗色透明边保持。
- **主题 token**：暗色画布/侧栏 `#000000` + 15% 白边、composer `#212121`、工具菜单 `#303030`、
  用户气泡 `rgb(50 50 50 / 85%)`（桌面/手机统一）、占位符 `#cdcdcd`、桌面文字 `#ffffff`；
  亮色侧栏 `#fcfcfc` + 10% 墨色边、气泡 `rgb(233 233 233 / 50%)`、占位符 `#8f8f8f`；保留
  `--sc-faint` 亮色 AA 改进。
- **字体**：`--sc-font-ui` / `--sc-font-mono` 切到 ChatGPT 实测系统栈（保留平台 CJK 与 Noto 兜底）；
  `--sc-fs-body` 16px、新增 `--sc-fs-composer` 17px；按钮字重 600；全局标题字距归零（首页标题
  `+0.07px`）；代码块 14px；图表字体常量同步系统栈。Inter / JetBrains Mono / Newsreader 字体
  文件保留给 Library studio 文档/幻灯片素材使用。
- **测试与文档**：更新 `frontend-next/e2e/workspace.spec.ts` 中随几何/颜色变化的断言，并修正
  一条基线即失败的手机会话工具菜单边距断言（393px 下按 7px 边距应为 x≥7 / 右缘≤386）；
  `DESIGN.md`、`frontend-next/README.md` 的 2000px 与旧色值段落改为 2026-12-21 实测值。

验证（当日）：`npm run lint:design`、`npm run lint`、`npm run typecheck`、`npm run build` 通过；
聚焦 Playwright 7 条（桌面 dock/composer、桌面工具菜单、首页 composer、手机暗/亮 composer、
中文问候、共享外观流程）全部通过；dev server 1440×900 与 2000×1100 实测侧栏 260 / 列 768 /
输入框 52 / 标题 24·28 保持一致，亮暗截图与线上 ChatGPT 主结构一致。Phase 2（顶栏 61px、
模型入口迁入消息框、停靠 composer 命中区与首页布局细节）与 Phase 3（工具菜单 220/224 卡片）
未在本次范围。

## 16. Phase 2 实施更新（2026-12-21 当日，顶栏与模型入口）

- **顶栏**：桌面顶栏 61px（8/16px 内边距、44px 动作命中区、20px 图标）；首页顶栏移除了模型触发器，
  只保留右侧会话动作；会话顶栏保留会话标题/选项下拉与右侧动作，按钮提升到 44px 命中。
  `--sc-topbar-height` 根值改为 61px（手机媒体查询继续用 56px / 各页面局部值）。
- **模型入口迁入消息框**：删除 `HeaderModelControls` 与所有顶栏模型触发器；桌面首页单行
  composer 新增模型/强度胶囊（`+` 之后），停靠 composer 与手机首页/会话共用同一胶囊
  （模型名 + 当前强度 + chevron；桌面 32px 视觉、手机 36px 视觉 / 44px 触控）。
- **滑块卡片**：点击胶囊打开 4 档思考强度滑块卡片（Auto / Fast / Balanced / Deep 对应原
  auto/fast/balanced/deep 持久化字段），卡片 280px 桌面 / 248px 手机（距 composer 左缘 22px），
  左缘对齐 composer，桌面首页在输入框下方展开，停靠与手机在输入框上方展开；白色滑块
  （`--sc-slider-thumb`，双主题固定）、`--sc-action` 填充轨道、4 个停靠点；值胶囊（当前强度 + 右箭头，
  可访问名称 `Model selection: <模型名>`）打开 `Select model` 列表，选模型后回到滑块卡片继续调档。
  滑块使用真实 `<input type="range">`（`role="slider"`、`aria-valuetext`、方向键/Home/End），
  弹层去掉可见描边，`data-view` 区分 effort/model 视图。
- **测试与文档**：更新 `workspace.spec.ts` 的模型选择器/顶栏/工具菜单断言，新增检查：
  首页与模型测试断言顶栏 61px、顶栏无模型按钮、composer 内唯一模型入口、滑块键盘调档、
  选模型回到滑块、停靠/手机弹层在输入框上方；`DESIGN.md` 与 `frontend-next/README.md`
  同步为「模型入口在消息框 + 滑块卡片、顶栏 61px」。

验证：`npm run typecheck`、`npm run lint`（含 `lint:design`）、`npm run build` 通过；
聚焦 Playwright 21 条（顶栏/模型滑块/工具菜单/首页/手机双主题/共享流程等）全部通过；
dev server 1440 亮/暗与 390 暗截图目检：首页顶栏只有右侧动作，composer 内胶囊与滑块卡片
（含 4 档点数、白色滑块、蓝色已选轨道）与 ChatGPT 参考图结构一致。

## 17. Phase 3 实施更新（2026-12-21 当日，工具菜单紧凑卡片）

按线上 ChatGPT 2026-12-21 实测（桌面 220×277 / 3 行菜单、手机 224×138 / 3 行菜单）重做工具菜单：

- **桌面紧凑卡片**：260px 宽、`--sc-radius-menu` 16px、6px 面板内边距、最大高度 `25rem`（400px），
  细滚动条 + 底部渐隐；`+` 触发按钮下方展开时与输入框左缘对齐、距输入框底 6px，停靠 composer
  上方展开时与输入框左缘对齐且距输入框顶 6px 以上；不支持线性缩放的 458px 输入框等宽面板已删除。
  行高 44px、圆角 10px（`--sc-radius-control`）、内边距 6/10px、14/20px 单行标题、20px 单色图标；
  提示文案从行内说明改为 `title` 提示，上传行保留快捷键胶囊（`Ctrl+U`，11px 胶囊在 14px 标题旁
  不再截断标题）；已选工具为 `#383838` 填充（`--sc-desktop-edge`）加 16px 勾选图标，悬停用
  `--sc-hover`。
- **手机紧凑卡片**：224px 宽、20px 圆角、`color-mix` 94% 表面（暗色 `#212121`、亮色白）、
  1px `--sc-phone-menu-border`（亮色 10% 墨 / 暗色 15% 白）、`--sc-shadow-phone-menu`
  `0 8px 32px` 阴影、6px 内边距；距 composer 顶 6px 并在左缘对齐（x = composer.x）。单列列表
  44px 行高、14px 圆角（新增 `--sc-radius-menu-item`）、内边距 4/10/4/4px、行内 10px 间距、
  16/24px 标题、20px 单色图标置于 36px 圆形 `--sc-hover` 图标底；无分组标题/分隔线/行内说明，
  暗色选中与悬停用 `--sc-phone-selected`，保留底部滚动渐隐。手机保持 Photos/Files/Add from
  library/…/Camera 顺序与原有菜单项；快捷键胶囊仅桌面显示；`backdrop-filter: none`。
- **结构与主题**：`ChatPage.tsx` 删除 `menuWidth` 状态，菜单宽度由常量 `DESKTOP_TOOLS_WIDTH = 260`
  / `MOBILE_TOOLS_WIDTH = 224` 控制，`menuOffset` 由触发按钮与 composer 的几何计算（桌面 6px、
  手机 6px）；菜单行统一由 `menuRow(icon, label, hint → title, trailing)` 组成，去掉 `leftSection`、
  `menuText`/`menuRowHint` 旧行内说明和预设彩色图标规则（单色墨色图标）。主题新增
  `--sc-radius-menu-item: 14px`、`--sc-shadow-menu-card`（亮：`0 8px 12px` 8% 黑 + `0 0 1px`
  62% 黑；暗：`0 8px 16px` 32% 黑 + `inset 0 0 1px` 20% 白 + `0 0 1px` 62% 黑）、
  `--sc-shadow-phone-menu`、`--sc-phone-menu-border`；桌面下拉内联 `boxShadow` 使用
  `--sc-shadow-menu-card` 覆盖 Mantine 菜单默认的 `--sc-shadow-float`。
- **测试与文档**：`workspace.spec.ts` 桌面工具菜单断言改为 260px 宽、左缘对齐输入框、高 400px、
  16px 圆角 / 6px 内边距 / 菜单阴影、44px 行高 / 10px 圆角 / 14px 字号 / 10px 左内边距，并确认
  行内不再出现 `Detailed report` 等说明文本；手机暗色测试改为确认 `Deep research` 项可见、
  canvas 采样菜单底色为 `[33,33,33]` 且 alpha 94%、20px 圆角 / 15% 白边 / 6px 内边距、首行
  44px 高 / 14px 圆角 / 16px 字号 / 36px 圆形图标底、菜单宽 224px 且 x = composer.x、与 composer
  间距 6px。`DESIGN.md` 与 `frontend-next/README.md` 更新桌面/手机工具菜单条款与图标尺寸说明。

验证（当日）：`npm run typecheck`、`npm run lint`（含 `lint:design`）、`npm run build` 通过；
聚焦 Playwright 7 条（工具菜单直接打开、桌面工具菜单+设置预览、首页 composer 平面、桌面模型
入口+滑块、手机模型选择、手机暗色工具/导航菜单、共享外观流程）全部通过；Storybook 构建与
目录测试 4 条（亮/暗 × 390/1440）全部通过；dev server 目检与实测：桌面暗/亮菜单
`[466,476.5,260,400]`（行 `246×44`、r10、14px、6/10px、20px 图标；暗 `#303030` + 菜单阴影、
亮 `#ffffff` + 浅阴影）与手机暗/亮菜单 `[7,286,224,432]`（r20、6px 内边距、行 `210×44`
r14 16px 4/10/4/4px、36px 圆形图标底、间距 6px）均与 ChatGPT 实测卡片一致。图片仅作本地
目检，不入库。

## 18. Phase 4 实施更新（2026-12-21 当日，对话正文与消息操作）

本次直接打开线上 <https://chatgpt.com/> 新建未登录会话（桌面 1440×900、手机 390×844，亮/暗），
实际发送带 H2、行内代码、列表、代码块、引用和表格的 markdown 消息后读取 computed style；发现并
修正了 Phase 0 的一处假设：

- **用户气泡实测修正**：此前 §3/Phase 4 预估的「中性灰气泡」来自旧资料/首页 token；线上会话
  实测亮色气泡 `#edf3fe` + 文字 `#2451da`，暗色 `#020562` + 文字 `#f6f9ff`，圆角 22px，
  内边距 10/16px，字号行高 16/24px，最大宽度 70%（桌面/手机一致），右对齐。已按实测更新
  `--sc-bubble` / `--sc-bubble-text` / `--sc-radius-bubble`，桌面与手机共用；设置页外观预览的
  气泡色随 token 同步。
- **正文与标题**：正文 16/26（`--sc-leading-prose: 1.625`，`--sc-fs-body` 16px）；H2 18/28、
  weight 600（`--sc-leading-heading: 28px`；标题字距归零）；H1 20/28、H3 16/26、H4–H6 16/26；
  段落/无序有序列表上边距 8px，引用/代码块/表格上边距 16px（表格与代码卡保留 16px 下边距）；
  列表左内边距 32px、项间无额外间距、marker 继承正文墨色（不再变暗）；行内代码 0.93em /
  weight 500、无边框、`0.25em` 圆角（`--sc-radius-inline-code`）、82% 中性底
  （`--sc-inline-code-bg`：亮 `rgb(238 238 238 / 82%)`、暗 `rgb(42 42 42 / 82%)`），手机端不再
  剥掉行内代码胶囊样式。
- **代码块**：实测线上为一体化 24px 圆角卡片（`--sc-radius-code-block`），亮 `#f3f3f3` /
  暗 `#303030`（`--sc-code-surface`），1px 5% 边（`--sc-code-border`），头部高 48px、仅保留
  12px 语言标签（隐藏代码图标，`--sc-code-header-ink` 亮 `#5d5d5d` / 暗 `#cdcdcd`），复制按钮
  44×44 绝对定位在右上角内缩 8px；代码正文 16/26，padding 0/16/16px；Socrates 的展开（以及长行
  换行）按钮保留在复制按钮左侧并同样使用 44px 命中区。标题/正文/表格/引用的间距与圆角同步。
- **引用与表格**：引用改为正文墨色（不再整体变暗）、左内边距 16px、0 上下内边距、由
  `::before` 绘制 4px 竖条（2px 边框 × 2，`--sc-quote-bar` 亮 10% 墨 / 暗 12% 白）；表格
  14/20（`--sc-leading-table: 20px`）、单元格 padding 8px、首列/末列外边 0、表头 weight 600、
  行分隔线 `--sc-table-rule`（亮 5% 墨 / 暗 6% 白），移除表头强分隔与 `tabular-nums`。
- **消息操作栏**：桌面目标 32×32、图标 20px、gap 4px、助手栏 `margin-inline-start: -4px`、
  距正文 4px、行高 32px（流式占位同高）；按钮圆角 8px（分享为 pill），用户消息按钮圆角
  10px、位于气泡下方 4px 并右对齐，桌面默认 opacity 0 仅悬停/聚焦显示；操作图标色新增
  `--sc-message-action-ink`（亮 `#8f8f8f` / 暗 `#afafaf`）；触控仍为 44px 目标与 20px 图标。
- **对话节奏**：删除 `.transcript` 的 24px flex gap 与旧用户工具栏负边距，按实测设置桌面
  用户→助手 44px、助手→下一用户 60px（视觉上气泡底到回复正文 80px），手机 20px/40px；
  虚拟列表 `gap` 归零并复用同一套作者间距规则；`--sc-radius-bubble` 22px、用户消息
  `max-width: min(70%, 42rem)` 在手机与日期分隔行同样生效；`.bottom > output` 统一绝对定位
  避免 gap 影响按钮排列。
- **测试**：更新 `mobile reference chrome...` 断言（26px 行高、4px 引用竖条/正文墨色、
  48px 代码头与 44px 复制、`#303030` 代码底、14/20 表格、70% 用户宽度等）；新增
  `conversation prose and message actions match the ChatGPT reference` 覆盖桌面亮/暗
  气泡色、正文/标题/行内代码/列表/引用/统一代码卡/表格、消息操作栏几何（32px、20px 图标、
  36px 步进、左移 4px、距正文 4px、用户气泡到回复 80px、用户操作栏隐藏）并输出亮/暗截图；
  `DESIGN.md`、`frontend-next/README.md` 同步 token 与对话规范。

验证（当日）：`npm run typecheck`、`npm run lint`（含 `lint:design`）、`npm run build` 通过；
聚焦 Playwright 11 条（Phase 4 新用例、手机参考/暗亮 composer、settling、附件气泡、编辑消息、
代码换行/展开、共享外观、桌面工具菜单等）全部通过；Storybook 构建与目录测试 4 条通过；
dev server 1440×900 与 390×844 亮/暗实测与线上一致：描述列 768、首条消息距顶 16px、
气泡 `rgb(237,243,254)`/`rgb(2,5,98)` 22px r/10-16 padding，正文 16/26，H2 18/28/600，
代码卡 `#f3f3f3`/`#303030` 24px 圆角/48px 头/44px 复制，表格 14/20/8px/6% 线，操作栏
32px/20px/4px gap/-4px 缩进与亮暗 `#8f8f8f`/`#afafaf` 图标色。

## 19. Phase 4 手机端补充（2026-12-21 当日，顶栏、分段移除与滚动条）

按线上 ChatGPT 手机首页（390×844，亮/暗）测量补齐手机端：

- **顶栏 61px**：手机聊天页顶栏统一为 61px（`theme.css` 手机根 `--sc-topbar-height: 61px`；
  `workspace.module.css` 的 `data-reference-chrome` / `data-phone-chat` / 会话顶栏同步去掉 50/52/56px
  旧值），左右内边距 16px。左侧菜单触发为 44×44 圆形实心盘：暗 `#303030` / 亮白色（`--sc-pill`）、
  0.5px `--sc-composer-border`（亮 10% 墨 / 暗 15% 白）、`--sc-shadow-chrome-disc`
  `0 4px 16px rgb(0 0 0 / 5%)`、24px 图标（首页 `PanelIcon`、会话 `MobileMenuIcon` 均 24px）。
  右侧动作沿用 44px 命中（首页 `Incognito chat` 等靠右 16px，会话保留分享/输出/会话选项）。
- **首页品牌字标**：移除首页 Chat/Tutor 分段控件（`ChatPage.tsx` 手机 header portal 不再渲染
  `ChatModeSwitch`，删除 `chat.module.css` 全部 `.homeMode` 规则）；首页顶栏中央改为 Socrates
  品牌字标（`BrandMark 20px` + `Socrates` 18/28 600，`--sc-text`，链接回首页，44px 高度），
  与线上 `data-header-wordmark` 的 18px/600 居中字标一致；会话页保留居中会话标题/选项按钮。
- **模式归入抽屉**：`ChatModeSwitch` 新增可选 `onSelect`；手机抽屉（`Navigation` 手机分支）
  在 Home 下加入「对话模式 / Conversation mode」标签与 40px 高两段胶囊（44px 触控伪元素），
  选中后走既有 `changeMode` 并关闭抽屉；深色抽屉轨道/滑块用 8%/14% 当前墨色混合；桌面仍走
  More 菜单里的 Chat/Tutor 单选。`mode transitions` 测试改为手机通过抽屉切换并重开确认。
- **滚动条**：桌面 `html/body` 与 `.viewport` 显式保持 `scrollbar-width: thin`、
  `scrollbar-color: color-mix(in srgb, var(--sc-text) 16%, transparent) transparent`（亮/暗均细、
  不恢复宽条），`scrollbar-gutter` 不变；手机按线上 `scrollbar-width: none` 在
  `styles.css` 手机媒体查询隐藏页面级滚动条（`.viewport` 与抽屉滚动区原本已为 `none`）。
- **测试与文档**：新增 `mobile chat header matches ChatGPT and moves mode into the drawer`，
  覆盖顶栏 61px、16px 内边距、44px 圆盘坐标/填充/边框/阴影/24px 图标、字标水平居中与 18/600、
  首页无模式单选、右侧动作 44px/距右 16px、亮暗圆盘切换、会话顶栏 61px、手机隐藏滚动条、
  桌面 `thin` 滚动条与抽屉模式切换；`DESIGN.md` 移动端规范与 `frontend-next/README.md` 同步。

验证（当日）：`npm run typecheck`、`npm run lint`（含 `lint:design`）、`npm run build` 通过；
聚焦 Playwright 14 条（手机顶栏/抽屉模式、手机参考、模式切换、手机暗/亮 composer、中文首页、
手机导航、附件气泡、键盘工具、模型选择、共享外观、桌面工具菜单、对话正文与操作等）全部通过；
Storybook 构建与目录测试 4 条通过；dev server 390×844 亮/暗截图与线上手机首页结构一致
（左圆实心菜单 + 居中 Socrates 字标 + 右 44px 动作；抽屉内 Chat/Tutor 胶囊 40px 高）。
