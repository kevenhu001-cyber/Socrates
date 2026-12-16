# Socrates 网页聊天视觉复核

2026-12-12。实现位于 frontend-next/app/routes/workspace.tsx、app/features/chat 和相应的 CSS Modules。本地预览使用 Local Dev 模拟数据。

## 对照图和视口

用户提供的文件保存在 %TEMP% 下。按 3 倍密度换算为 CSS 像素。系统状态栏不在网页内重画。

- 侧栏 codex-clipboard-df779566-4b4f-41c6-b500-695e3e591398.png，1200×2551，约 400×850
- 首页 codex-clipboard-baeff10f-66ca-41ff-a00f-a44c9614e286.png，1200×2535，400×845
- 科学题 codex-clipboard-17a2de55-5ee4-4fa7-a7d7-94684906ef05.png，1200×2670，400×890
- 工具进度、连续调用、混排、搜索中和完成态依次使用以下 JPG，均为 1200×2670，400×890
  - codex-clipboard-32fe4c79-52b4-409c-815c-cee8662a4b4c.jpg
  - codex-clipboard-c2741085-35de-4a30-b972-cc8b59072c06.jpg
  - codex-clipboard-e71586fd-1eb5-4f32-b0a3-d527a84322cd.jpg
  - codex-clipboard-e71b226d-c171-4016-b270-a78151782f32.jpg
  - codex-clipboard-904cce18-f45d-456b-8bfb-97af68130c22.jpg

## 全屏与局部复核

浏览器截图在本机 test-results/mobile-review/，不提交生成文件。Playwright 按 1× 捕获，像素尺寸等于 CSS 视口。中文交互另用内置浏览器 400×850 逐帧目测，在 773×781 核对桌面标注位置。

| 范围 | 最初问题与改动 | 复查依据 |
| --- | --- | --- |
| 首页和输入 | 收起状态改为 48px，水平留白 5%，两行问候置中，三项导航 | mobile-home.png、mobile-home-editing.png、mobile-tools.png，390×844。手机键入时扩展，发送后恢复单行和蓝色停止按钮 |
| 导航 | 手机功能行原有固定高度截字。改为至少 60px 并允许换行。隐秘聊天移至右上 | 中文抽屉的主页、学习中心、更多和底部新建均完整。773 宽时隐秘聊天图标中心约在 x=747。桌面深浅色见 chat-glass-desktop-dark.png 和 chat-glass-desktop-light.png，1280×850 |
| 工具和插件 | 在正文位置显示静态图标、灰色步骤和可展开来源，减少重复回调 | 本地发送 SVG 演示，看到搜索中、两个站点标签和 GitHub 行，完成后可展开来源，历史标题变为“用切线理解导数” |
| 科学题 | 完成时切换渲染器使图像被裁切。普通 SVG 继续使用隔离的响应式绘图容器。工具网格改为允许缩小，避免交互图超出右边界 | 内置浏览器确认坐标轴、两条线、切点和公式完整。science-dark-390.png、science-light-390.png 为 390×940，science-dark-1280.png、science-light-1280.png 为 1280×940。复查窄屏图表两侧边缘可见 |

保留 Socrates 名称、学习中心、模型和听写功能。网站无图标时用首字母。参考图中的具体内容用本地示例替代。只验证模拟调用和浏览器视口，未接入外部账号或实机键盘。

最后一次检查发现开发版 OpenUI 调试按钮会挡住手机发送键。窄屏隐藏它后，science-light-390.png 右下角已无调试覆盖，发送和分段 SVG 断言均通过。科学题浏览器用例没有捕获页面错误。前后端类型检查、传输测试 12 项、服务端协议测试 13 项、workspace.spec.ts 中 7 个不同场景通过。

final result: passed

## 2026-12-13 桌面聊天首页视觉核对

参考图位于 C:/Users/Jiacheng/AppData/Local/Temp/ 下。实现截图保留在本次会话的浏览器工具输出中，未写入仓库。预览地址为 http://localhost:5180/ 。

| 状态 | 参考文件 | 原图像素 | 实现截图与 CSS 视口（1×） |
| --- | --- | --- | --- |
| 展开工具菜单 | codex-clipboard-fb35338b-d6eb-4865-99f4-ece0169a04e2.png | 2456 × 1686 | 1228 × 843 |
| Gmail 与短消息 | codex-clipboard-027f2751-a659-4dcb-b680-b0556750a445.png | 2491 × 1752 | 1246 × 876 |

按 2× 折算参考图。全页核对使用深色、中文、聊天模式，隐藏侧栏。保留 Socrates 品牌、辅导模式、实际推理强度与可用工具。

- 首轮查看发现语音图标对比度低，菜单分组占用高度。调整前景色并在桌面收起分隔和分组标题。复查菜单位置为 (294, 446)，尺寸 640 × 320。输入框为 (294, 398)，尺寸 640 × 44，间距 4px，与参考一致。
- Gmail 首轮图标有白底。去掉彩色应用图标衬底后复查整页，图标、蓝色名称和正文同行。输入框为 (303, 414)，尺寸 640 × 44。随窗口垂直居中，较第二张图向下偏移 16px。
- 在本地示例账户验证了应用选择与移除、长文本换行、侧栏切换和明暗主题。390 × 844 手机视口保留两行输入布局。重启本地预览后未见控制台错误。没有发送消息或调用真实邮箱。

final result: passed

## 2026-12-13 手机浏览器复核

对照 1000039440、1000039443、1000039444 和 1000039445 四张截图。去掉系统状态栏和浏览器地址栏后，按约 2.25 倍像素密度折算，在 Chromium 的 400 × 788 CSS 像素视口检查。

- 首页标题中心约在 y = 343。按用户要求保留动态水印和轻阴影，打开扩展菜单时隐藏标题及水印。
- 输入框位于 (16, 677)，尺寸 368 × 87。扩展菜单位于 (16, 255)，尺寸 368 × 418。两者间隔 4，深色背景均为 #212121，浅色均为白色。
- 任务页首张示例卡片从 y = 227 开始，卡片高 108，间距 20。插件页搜索框从 y = 63 开始，高 36。内容、图标和模式名称沿用 Socrates 的功能与本地示例数据。
- 复核了手机及 1280 × 788 桌面深浅色截图。工作区的两项手机回归用例通过，覆盖窄屏、缩短视口、滚动、焦点恢复及导航。未测试真机输入法。

final result: passed

## 2026-12-15 持续视觉巡检问题清单

巡检环境：`frontend-next` + `dev-stub/localApiStub.mjs`，`http://localhost:5190/`；中文界面，桌面 1440×900 与手机 390×844，明暗主题。截图只保存在本机浏览器工件目录，不提交生成图。

| 编号 | 状态 | 场景 | 问题 / 结论 | 依据与处理 |
| --- | --- | --- | --- | --- |
| VQA-01 | 已修复，已复图验证 | 桌面深色 `/chat/local-stub-derivative` | 用户气泡为饱和蓝 `#173e75`；设计基准要求深色用户气泡保持中性灰（约 `#202020–#303030`），蓝色只用于链接、焦点与选择 | `docs/design/chatgpt-alignment.md`；`docs/ref/chatgpt-parity.md`。已删除 `app/theme.css` 默认深色中的蓝色覆盖，实测气泡恢复 `rgb(48, 48, 48)` / `#303030` |
| VQA-02 | 待设计负责人裁决 | 桌面侧栏 | 当前实现为 `clamp(248px, 20vw, 304px)`，1440px 视口实测 288px；`frontend-next/README.md` 与 `docs/ref/chatgpt-parity.md` 仍写明桌面展开侧栏 260px。最新提交明确改成 fluid，属于“文档基准”和“最新实现意图”冲突，不擅自回退 | 需要设计负责人确认以哪个为准 |
| VQA-03 | 已排除 | 手机首页“+”工具菜单，390×844 | 菜单内容总高超过视口，但浮层本身被限制在视口内（实测 y=308、h=418、bottom=726），内部可滚动；不是溢出缺陷 | 不修复 |
| VQA-04 | 已修复移动端，已复图验证；桌面行为保留原验收 | 学习中心主导航 | 手机抽屉把“学习中心”收进 Socrates 字标菜单，主导航只剩新对话/资料空间/插件/更多；旧移动验收明确要求抽屉中的主页、学习中心、更多完整可见，且最新导航改造说明未记录删除该入口。已在“新对话”后恢复直接入口并实测可进入 `/learning`；桌面侧栏在辅导模式才显示学习中心是现有聚焦测试明确验收的条件行为，未改动 | `frontend-next/design-qa.md` 既有手机验收；`app/routes/workspace.tsx`；390×844 复图 |
| VQA-05 | 已排除 | 移动抽屉外缘，390×844 深色 | 边缘“环形残影”已定位为半透明遮罩下露出的首页问候语句号“。”；顶部大圆环是搜索按钮的既有 inset 双环焦点态。二者均不是额外残影或错误控件 | 不修复 |
| VQA-06 | 已修复，已复图验证 | 深色桌面侧栏 / 移动抽屉 | 默认深色侧栏被覆盖为 `#050505`，与纯黑画布几乎无层级；设计标准明确要求画布、侧栏依明度区分，深色侧栏范围为 `#171717–#212121` | `docs/design/ui-design-standard.md`；`docs/design/chatgpt-alignment.md`。已将默认深色 `--sc-sidebar` 恢复为 `#171717`，桌面实测 `rgb(23, 23, 23)`，移动抽屉实测在标准范围内 |
| VQA-07 | 已排除 | 桌面聊天“+”工具菜单 | 菜单与输入框同宽曾疑似违背旧 compact popover 基准；进一步核对 2026-12-13 桌面核对记录，用户参考实现明确为菜单与输入框同宽（当时均为 640px、间距 4px），当前 `size` middleware 是在复现该已验收规格，不是误写 | 不修复；旧 `frontend/e2e` 快照仅作历史参考 |
| VQA-08 | 已修复，已复图验证 | 桌面/手机首页输入区、手机会话顶栏 | 空草稿时出现两个语音入口：普通麦克风“语音输入”和蓝色波形“语音听写”；二者调用同一个听写动作，且波形模仿 Socrates 并不具备的实时语音模式。规范明确“不采用 waveform / voice-mode entry point”，“microphone is the one and only dictation control” | `docs/ref/chatgpt-parity.md`；`docs/design/mobile-effort-reference-2026-12-06.md`。已移除 voice shortcut/portal 与顶栏宿主，空草稿也始终显示发送箭头，仅保留唯一麦克风；桌面 1440 与手机 390 实测均只有“语音输入 + 发送消息” |
| VQA-09 | 已排除 | 桌面关闭状态 Canvas | DOM 探针可见“关闭画布”位于视口外，疑似泄漏；实际轨道 `overflow:hidden` 将其视觉裁切，且容器带 `inert`，程序化 `.focus()` 不能聚焦。它是折叠动画保留的隐藏面板，不是可操作外露控件 | 不修复 |
| VQA-10 | 已修复，已复图验证 | 桌面 `/scheduled` 空态，1440×900 | 空态说明使用整页居中密度（最小高度 40dvh），把紧随其后的任务模板推到约 140px 空白之后；任务标准要求“空态说明及可行动模板”构成连续工作流。已有共享 EmptyState 的 `panel` 密度正适合“后面还有操作内容”的页面，已仅在桌面空任务态使用；手机参考布局保持原 page/覆写密度 | `docs/design/ui-design-standard.md`；`app/ui/EmptyState.tsx`。复图后首张模板贴近说明，手机首张卡仍约 y=227；聚焦测试新增首卡 y<360 断言 |
| VQA-11 | 已修复，已复图验证 | `/library` 首次空态，手机 390/320 与桌面 1440，明暗主题 | 空库时只显示通用说明文案，唯一上传动作被收入“创建”菜单；设计审计明确要求移动空库保留“参考固定的上传磁贴”作为首个可行动路径，不能退化为隐藏入口 | `docs/design/socrates-design-system-audit-2026-12-06.md`；`docs/design/ui-design-standard.md`。已新增 Library 私有首用上传区：手机沿用模板卡语言呈现 7:5 上传磁贴，桌面将同一磁贴降级为布局结构并只显示直接上传按钮；复图确认无横向溢出。新增聚焦用例覆盖 390/1440、直接上传按钮和 file chooser；`workspace.spec.ts` 该用例通过 |
| VQA-12 | 已修复，已复图验证 | `/learning/knowledge`“诊断一个主题”，320/390/1440 | Mantine `Group grow` 在 320px 视口按等分计算，把主题输入压到约 119px，同时仍把按钮留在同一行；输入已不具备可用文本编辑宽度 | 移除 `grow`，输入使用 `flex: 1 1 14rem` 并允许按钮在极窄视口换行右对齐；320px 输入约 254px，390px 与桌面保持同行。聚焦用例覆盖三档宽度、无横向溢出和截图 |
| VQA-13 | 已修复，已复图验证 | 全局 Mantine 按钮；学习中心“开始辅导 / 开始诊断”为最清晰可见案例 | `root.tsx` 为减小关键 CSS 手工逐组件引入 Mantine 样式时，把 `UnstyledButton.css` 放在 `Button.css`、`ActionIcon.css` 等派生组件之后；`UnstyledButton` 的透明背景/零边框后覆盖了派生组件，导致 Mantine 主按钮与 default 按钮失去填充和描边，渲染成裸文本。上游合并版 `styles.css` 中该 primitive 位于派生组件之前 | 已将 `UnstyledButton.css` 移到所有 Mantine 组件样式之前。深色下“开始诊断”实测恢复 `rgb(243, 243, 243)` 填充与深色文字；320/390/1440 复图确认主要操作成为清晰胶囊按钮且无溢出。聚焦用例新增非透明背景和前景/背景不相同断言 |
| VQA-14 | 已排除 | 手机空 `/projects`，390×844 | 顶部右侧圆形编辑图标与右下角“创建项目”胶囊曾疑似重复主导作；核对后顶部图标是全局新对话入口，底部浮层才是项目上下文创建动作，且现有 phone-empty CSS 明确为有意处理 | 不修复 |
| VQA-15 | 已修复，已复图验证 | 手机 `/settings/general`、`/settings/display`、`/settings/account`，320/390，明暗主题 | 设置索引已是连续大圆角分组，但详情页仍使用全宽透明行；“方案与用量”也在黑画布上裸露排布，和同一导航体系的分组内嵌语法断裂。用户提供的移动设置参考拆解要求相关行放入纯色分组卡、卡内用从文字列开始的发丝线分隔 | 已在手机断点把 `preferenceGroup` 改为复用 `--sc-group` / `--sc-radius-panel` 的连续卡片，行内补横向安全 padding，分隔线改为左右内嵌的伪元素发丝线；账户用量摘要复用同一移动分组表面。深色/浅色复图均成卡，显示设置 320px 无横向溢出。新增聚焦用例覆盖卡片背景/圆角、内嵌分隔线、账户用量分组和两张截图；生产预览该用例通过 |

| VQA-16 | 已修复，已复图验证 | 手机 `/settings/personalization`，390，深色 | 同一页面两类多行输入并存两种视觉语言：自定义指令用 SDK Textarea `outline`（黑底上只剩永久描边），记忆输入用填充表面；规范禁止无意义描边并要求输入框以填充表面+焦点表达，全应用既有输入（资料空间搜索等）也统一为 `soft` 填充 | `docs/design/ui-design-standard.md`（克制层级、输入框几何）；SDK Textarea 既有 `soft` 变体。已将两处自定义指令输入改为 `variant="soft"`，复图后与记忆输入同属填充控件族：soft 实测约 `#2b2b2b`（白色 12% 叠加），Mantine 输入 `#2e2e2e`，明度差在发丝级。输入框 24–28px 大圆角属于规范阶段 C 的全局收敛项，SDK/Mantine 输入目前均为 8–10px，不做单页特例 |

| VQA-17 | 已修复，已复图验证 | 手机 `/settings/personalization` 跨会话记忆表单，390，浅色最明显、深色同存 | 记忆表单的 Mantine TextInput/Textarea 在浅色下渲染为白底描边（白画布上靠描边表达存在），与同页自定义指令的填充输入正好相反；深色下两者碰巧明度接近才不明显。规范要求输入以填充表面表达、禁用无意义描边，浅色交互面为 `#f4f4f4` | `docs/design/ui-design-standard.md`。已将标签/记忆两个输入迁移为 SDK `Input`/`Textarea` 的 `soft` 变体并复用 `.field` 标签模式，与自定义指令同一原语族；浅色复图四处输入同为填充灰、无描边，深色复图填充/圆角/内边距完全一致 |

| VQA-18 | 待设计负责人裁决 | 手机搜索框跨页不一致，390：插件页 vs 资料空间/设置 | 三种移动搜索处理并存：资料空间用共享 DirectorySearch 的默认 soft 填充（约 12% 白）；设置搜索用 5% 淡填充；插件页在移动断点被显式覆盖为透明底 + 1px 描边环。规范合同要求“统一搜索”，且禁止无意义描边；但透明描边是 2026-12-14 `32a3e28b3`（对齐手机端聊天、插件与任务页面布局）按移动参考图有意引入，规范 v4 更早 | 需要设计负责人确认移动目录搜索的 canonical 处理（填充或描边），再统一三处；不擅自覆盖最近的意图性对齐 |

补充：本轮验证时 `lint:design` 先失败，原因是最新聊天样式新增了未入基线的字面圆角，以及守卫把 `mask-image` 中只控制透明通道的黑色误判为可见颜色。已将相关圆角收回既有 `--sc-radius-*` 角色，并修正守卫的掩码误报；`npm run lint:design`、`npm run typecheck`、`npm run lint` 已通过。

### 提交设计负责人的待裁决汇总

以下条目巡检无法自行裁决（文档基准与近期有意实现冲突，或需要选型决策），请设计负责人定夺；确认方向后可按共享原语逐项统一：

1. **VQA-02 桌面侧栏宽度**：文档写 260px，最新实现为 `clamp(248px, 20vw, 304px)` 流体宽度。
2. **VQA-18 移动搜索框**：填充（资料空间/设置）与透明描边（插件页，12-14 参考对齐）三种处理并存，需指定唯一 canonical 处理。
3. **输入框大圆角（规范阶段 C）**：规范目标 24–28px，SDK/Mantine 输入当前均为 8–10px，属全局收敛项，需确认是否启动及节奏。

## 2026-12-16 视觉基线与组件统一

本轮以视觉/动效基线收敛为目标，复核了桌面 1440×900、手机 390×844、明暗主题，以及工具活动、SVG/函数/柱状/热力/雷达图和交互面板的本地示例。截图保存在本机浏览器工件目录，不提交生成图。

### 待裁决项结论

- **VQA-02 侧栏宽度**：保留流体 `clamp(248px, 20vw, 304px)`（1440 实测 288px）；260px 是参考测量值，不是硬约束。`frontend-next/README.md` 已改为当前口径。
- **VQA-18 手机搜索框**：统一为 `DirectorySearch` 的 soft 填充，插件页移除透明底 + 描边的移动覆盖；设置侧栏搜索保留 5% 的 quiet rail 例外，因为它属于导航栏而不是目录页。
- **输入框圆角（阶段 C）**：确定紧凑输入/搜索统一 `--sc-radius-control`（10px），仅 composer 使用 `--sc-radius-composer`（28px）；不再追求 legacy 24–28px 的全量输入圆角。

### 本轮落地

| 范围 | 调整 | 复核 |
| --- | --- | --- |
| 消息目录控件 | `.outline` 改为块级 `flex` + 内容宽，独立于工具行；保留 32/44px 命中与 hover/focus 反馈 | `rich-top-light-desktop.png`、`rich-top-light-mobile.png` |
| 工具与来源 | 工具行保持无框 muted disclosure；展开详情贴齐阅读列；来源标题优先、host 独立 | `demo-expanded-light-desktop.png` |
| 图形统一 | `LiveFigure` 复用 `FigureCard`：独立图形共享 quiet frame、标题（工具结果显示标题，嵌入面板内保持隐藏）、caption 与 `--sc-figure-gutter`；面板内自动去嵌套框 | `demo-done-light-desktop.png`、`demo-done-dark-desktop.png`、`surface1-*` |
| 交互面板 | 无标题面板不再渲染空 head 文本列，badge 回到阅读边缘；面板标题统一为 16px/600；disabled 重置按钮改为无填充弱文本 | `surface2-light-desktop.png`、`surface2-dark-mobile.png` |
| 图表主题 | 新增 `--sc-chart-line` / `--sc-chart-grid`（含 Philosophy 覆盖）；tooltip 用 `--sc-radius-row` / `--sc-shadow-float`；热力图从 panel surface 过渡到 primary；雷达 splitArea 使用 grid；动画 200/100ms；sandboxed `VizCard` 文档解析主题 token | `viz-light.png`、`viz-dark.png`、`viz-region2-light.png` |
| 组件与动效 | 插件手机搜索统一 soft 填充；队列横幅、学习菜单、工作台搜索改用语义圆角；灯箱、文件预览、“更多”菜单的 JS 过渡时长对齐 motion token | `plugins-light-mobile.png`、`plugins-dark-mobile.png` |

### 机器检查

- `npm run typecheck`：通过。
- `npm run lint`：通过；`lint:design` 当前剩余 77 处（literal-color 19、literal-font-size 27、literal-font-weight 2、literal-motion 3、literal-radius 26），本轮只随实际减少下调 3 处圆角基线。
- 聚焦单测：`activityRuns`、`figureData`、`semantic`、`latex` 共 4 个文件 24 项通过。
- 聚焦浏览器用例（Chrome，本地 dev server）：document/Mermaid figures、intelligent surfaces、geometry SVGs、science answer 共 4 项通过。`science answer` 中“Creating interactive view”断言按当前内联活动设计更新为文本行（无详情时不暴露空 disclosure 按钮）。
- 额外观察：同一 dev audit 配置下尝试 OpenUI workspace 的 Escape 关闭用例未关闭原生 dialog（焦点/cancel 路径，未触及本轮文件），未计入通过项；建议在 CI 预览构建复核。
- 未运行完整 e2e/Storybook：本轮未新增共享组件或 Storybook 变体；完整套件按根验证预算留给 CI。
