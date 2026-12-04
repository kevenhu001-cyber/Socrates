# Socrates 设计规范与主题

本文是 SPA 设计实现的查找入口，描述当前产品的视觉语言与代码归属。具体令牌值和组件行为以代码为准；修改它们时同步维护本文。客户端边界及样式加载顺序见 [UI 结构](ui-structure.md)，工程约束与验证预算见 [AGENTS.md](../../AGENTS.md)。

## 设计方向与参考

Socrates 采用中性、克制的界面：阅读内容优先，导航和工具保持清晰但不喧宾夺主。用留白、字号和少量表面层次组织内容；交互控件需要明确的状态和足够的点击区域。品牌、真实数据和 Socrates 的功能结构始终属于产品自身。

OpenAI 官方 [Apps SDK UI](https://github.com/openai/apps-sdk-ui) 与 [公开 UI 指南](https://developers.openai.com/plugins/concepts/ui-guidelines) 是基础控件、交互与无障碍设计的参考；它们面向嵌入式应用，不是 ChatGPT 本体的完整规范。Socrates 保留独立的主题与品牌。社区 UI Kit 和用户提供的截图只用于辅助观察。借鉴布局或交互时先对照现有页面和移动端参考，明确目标表面、状态和尺寸；不要为了匹配截图引入独立灰阶、照搬不存在的功能，或改变其他页面的密度。截图中的系统状态栏、设备尺寸与浏览器内容区域应分开测量。参考与现有契约冲突时，以当前代码及仓库约束为基准；有意改变契约时，应在改动中说明范围并更新相关参考和验证。

## 主题与令牌的所有权

| 需要改变什么 | 来源 / 所有者 | 约束 |
| --- | --- | --- |
| SPA 调色板、语义颜色和主题覆盖 | [`frontend/src/styles/themes.css`](../../frontend/src/styles/themes.css) | 唯一活动调色板，在样式入口中只导入一次且最后导入。表面读取 `--ui-*` 语义角色，不在组件中复制色值或旧调色板。 |
| SPA 间距、字号、圆角、控件及布局几何 | [`frontend/src/styles/tokens.css`](../../frontend/src/styles/tokens.css) | 优先复用现有令牌；修改共享值前检查所有使用表面，不把局部截图尺寸直接升级成全局值。 |
| 共享 UI 基础令牌 | [`packages/theme/src/ui.ts`](../../packages/theme/src/ui.ts) 和 [`tokens.ts`](../../packages/theme/src/tokens.ts) | 生成的 `frontend/src/styles/foundations/tokens.generated.css` 不手改；在 `frontend/` 运行 `npm run generate:ui-tokens` 更新。Web 的最终颜色仍由 `themes.css` 决定。 |
| 页面与组件几何、交互状态 | 对应 surface owner 和共享组件 | 按下方表格修改，不新增平行的页面调色板或第二个桌面 owner。 |

主题有两个独立维度：颜色模式 `light` / `dark` / `system`，以及风格 `socrates` / `philosophy`。`system` 跟随系统解析为明暗模式；风格由 [`displayPrefs.ts`](../../frontend/src/displayPrefs.ts) 的 `THEME_STYLES` 与 `themes.css` 协同维护。任何新表面都要使用语义角色，确保两种风格及明暗模式都能工作；不能假设深色页面纯黑，也不能以截图中的颜色覆盖其他主题。

常用颜色角色：页面 `--ui-bg-page`，侧栏 `--ui-bg-rail`，面板 `--ui-bg-panel`，抬升表面 `--ui-bg-raised` / `--ui-bg-surface`，主要 / 次要文字 `--ui-text-primary` / `--ui-text-secondary`，边界 `--ui-border-subtle` / `--ui-border-default`，操作强调 `--ui-accent-action`。具体颜色及角色映射以主题文件为准；状态色用于传达状态，不作为任意装饰。四级背景关系由 `lint:surface-ladder` 检查。

## 共同的视觉语法

- **文字**：使用自托管字体与字号、字重令牌。常规界面使用 Geist Sans 和 Noto Sans SC，等宽文本使用 Geist Mono；展示字体仅用于已有的展示场景。不要在新组件里固定字面字号或字重；保留用户字号偏好和中文标点的全宽字形。
- **间距和圆角**：使用 `--ui-space-*` 和 `--ui-radius-*`，根据用途区分行、控件、对话框和输入框。不要为了统一而把侧栏行、聊天气泡、胶囊按钮和对话框压成同一种形状。
- **控件**：优先使用 [`react/ui/v3`](../../frontend/src/react/ui/v3) 的适配原语，以及 [`react/ui/page`](../../frontend/src/react/ui/page) 的页面组件。基础尺寸为 32 / 40 / 44px；现有桌面常用 36px，搜索胶囊 42px。手机目录的 36px 搜索和 40px 标签是独立参考，不随桌面统一调整。触摸目标及安全区需在实际布局中保留。
- **状态与可访问性**：交互必须有清晰的 hover、pressed、selected、disabled 和键盘焦点状态；使用 `--ui-focus-shadow`，保留强制颜色模式回退。不要仅凭颜色表达状态，也不要为了视觉截图移除焦点提示或真实可用的操作。
- **图标**：优先复用项目图标与令牌阶梯（导航 20、操作 18、指示 16px）；图标尺寸不等于可点击区域。文本和图标应随主题前景色变化。
- **层次**：正文尽量直接置于页面，卡片用于需要分组或承载交互的内容。设置页手机分类和常规选项使用主题化分组表面；避免为每一层内容重复加框。桌面和移动端可采用不同布局，但语义、功能和状态保持一致。

## 表面归属

| 表面 | 实现与样式入口 |
| --- | --- |
| 桌面侧栏、顶栏、输入框、对话 | `frontend/src/styles/parity/{sidebar,topbar,composer-unified,transcript}.css` |
| 手机侧栏与外壳 | `frontend/src/styles/polish/mobile-sidebar.css`、`mobile-shell.css` |
| 手机目录 | `frontend/src/styles/polish/mobile-directories.css`；参考 [`mobile-reference-2026-10-04.md`](../ref/mobile-reference-2026-10-04.md) 及其后续更新 |
| 设置 | `frontend/src/react/settings/`、`frontend/src/styles/features/settings-page.css` |
| 通用页面与覆盖层 | `frontend/src/react/ui/page/`、`frontend/src/styles/features/page-kit.css`、`frontend/src/styles/features/surfaces.css` |

手机侧栏使用单列抽屉：顶部提供品牌、搜索和关闭入口，导航与项目位于最近对话上方，账户固定在底部。手机设置首页的分类可以独立滚动，底部搜索始终可用。打开分类后，返回键会恢复列表位置，并将焦点交还给原分类。

营销站 `site/` 和原生 Android 客户端有各自的实现与发布流程；这里的 SPA CSS 不自动约束它们。共享设计意图时应在各自的实现中核对平台约束，而不是跨平台复制 Web CSS。

## 体验收敛

- 登录采用无外围卡片的聚焦式表单，保留 Socrates 品牌、现有登录路径和真实的焦点/校验状态。
- 桌面设置以浅层分类导航与平坦内容区组织；分类标题只出现一次，普通偏好立即保存，供应商密钥仍需显式保存。
- 模型供应商以官方预置目录为入口，选中后优先配置密钥与模型 ID；兼容性与推理参数收纳到高级设置。保存密钥并不等于已验证服务连通。
- 对话活动默认仅保留一条公开状态；工具成功结果进入正文，技术日志不进入公开活动。供应商提供的公开摘要标题可以替代通用思考提示，网络等待、授权和错误仍使用真实状态。
- 登录、设置、活动详情使用统一的短时内容揭示动效；具体布局先提交，动画只影响透明度和位移，并尊重减少动效设置。
- 对话自动跟随以读者意图为准：流式文字、迟到的图片/公式和输入框尺寸变化共享一个连续的阻尼跟随，不为每个增量重启动画；用户向上滚动立即退出跟随。点击回到最新消息时使用距离感知的短滑动，目标随内容增长更新。键盘与提交锚点仍有独立的布局所有权，减少动效模式直接定位。

## 后续改动的工作方式

1. 先确定目标表面的 owner、现有组件与参考状态；区分产品现状、历史截图和新的设计意图。
2. 用现有组件和语义令牌实现；只有跨表面确有共同含义时才新增共享令牌。检查浅色、深色、两种风格、较窄视口、较大字号和焦点 / 禁用等受影响状态，不靠硬编码特定截图数据。
3. 依据 `AGENTS.md` 的验证预算运行类型检查和适用的单项检查；触及受保护表面时选择规定的一个 Playwright spec。视觉变更检查截图，并说明未覆盖的主题或视口。完整 lint 和视觉套件属于发布 / CI 范围，不作为每次改动的默认步骤。
4. 变更共享视觉契约时，同步更新本文、相关参考与适用守卫；只改变单一表面时记录其范围，避免把局部选择写成全局规则。

现有自动守卫包括 CSS cascade 与债务、surface ownership、mobile CSS、背景阶梯、焦点环、控件尺寸、字重和中文标点字体；完整列表与当前验证规则见 [AGENTS.md](../../AGENTS.md)。守卫能限制漂移，但不能替代视觉检查与交互审查。


## 公开设计系统对照与组件收敛清单

参考：[OpenAI 插件 UI 指南](https://developers.openai.com/plugins/concepts/ui-guidelines)、[Apps SDK UI](https://github.com/openai/apps-sdk-ui)、[通过 MCP 提供 UI](https://developers.openai.com/plugins/build/chatgpt-ui)。这些是 ChatGPT 内嵌应用的公开契约，不能替代 ChatGPT 私有主界面规范。Socrates 提取可复用的视觉、交互和无障碍原则，保留自身品牌、中文排版、Philosophy 主题和工程结构。

本轮源码审查确认已有 SDK 组件接入，但 SDK 在 `body[data-theme]` 再声明一套语义变量，会令 SDK 组件和原有 CSS 在相同设置页使用不同表面、文字、状态色、字号、焦点及边框。统一桥接归属于 `themes.css`，在根和 body 两处将 SDK 角色映射到产品令牌，不引入第二套颜色。直接采用 SDK 已实现的可访问控件；保留原生文件/日期/选择控件和错误恢复组件的浏览器语义；不为了统一外观改变移动键盘或虚拟列表所有权。

| 组件族 | 当前代码入口 / 共享基础 | 本轮处理及后续验收要求 |
| --- | --- | --- |
| 主、次、轮廓、幽灵、危险、图标按钮 | `react/ui/v3/button.tsx`、`react/ui/Button.tsx` | SDK 调色板、32/36/40/44 尺寸映射、加载态和忙碌状态已统一；小图标保持紧凑档，图标按钮须有可访问名称。 |
| 输入框、多行输入、搜索、选择框 | `react/ui/v3/{input,textarea,native-select}.tsx`、`PageSearchField`、`PreferenceSelect` | SDK 边框、占位符、字体、焦点色接入令牌；错误状态同步真实字段；搜索保留单一边框。验收长标签、自动填充、窄屏与键盘。 |
| Checkbox、Switch、Radio、Slider、分段控件 | `react/ui/v3`、`PageTabs`、`react/settings`、`react/intelligent-ui` | 已统一 SDK 色彩角色、分段背景和开关状态；本地语义控件继续走原生键盘行为；验收选中、禁用、焦点、指针和键盘操作。 |
| 菜单、模型选择、popover、tooltip | `react/menu`、`react/composer`、`react/topbar`、`styles/components/menu.css` | SDK 菜单圆角/间距/颜色与自有表面共享令牌；保留锚点定位和关闭时焦点归还。避免在业务页写第二套容器皮肤。 |
| Dialog、Drawer、确认、详情 | `react/dialog`、`react/confirm`、`react/detailSurface`、`styles/polish/motion.css` | 复用语义色与动效时间；保留小屏抽屉、焦点约束和安全区，不复制另一产品的对话框布局。 |
| Badge、静态标签、Avatar、Indicator | `react/ui/v3/badge.tsx`、`packages/ui/src/primitives`、SDK | 状态颜色来自语义角色；图标采用一致尺寸；状态不可仅靠颜色传递，非交互标签不做按钮。 |
| 卡片、按压卡片、学习卡和列表项 | `SectionCard`、`UiCard`、`UiPressableCard`、`react/pages` | 共享交互卡和按钮采用颜色过渡，不缩放内容；禁用真实阻止点击；复核各业务卡片避免无意义套框。 |
| 空状态、错误态、加载、Toast | `PageEmptyState`、`PageStatus`、`PageLoadingState`、`styles/components/toast.css` | SDK 空态使用同一文字梯级；错误恢复保持独立可加载；短等待不闪烁，长等待只保留一个活动反馈。 |
| 侧边栏、页头、账户与导航 | `packages/ui/src/shell`、`parity/{sidebar,topbar}.css`、`page-kit.css` | 保留自有页面结构；中性层次、图标和焦点由共享令牌管理。验收折叠、滚动长标题、小屏抽屉及账户菜单。 |
| Composer、附件、语音和发送 | `packages/ui/src/composer`、`react/composer-input`、`parity/composer-unified.css` | 不改已确认的输入框布局；按共享控制状态/动效审查附件、发送、停止、录音；键盘避让优先于装饰性动画。 |
| 对话、Markdown、代码、公式、图片 | `react/message-list`、`react/render`、`parity/transcript.css` | 内容优先，保留语义标题和代码边界；自动跟随已在前一轮处理。验收多行代码、长公式、来源图标、正文图片和阅读位置。 |
| 思考、工具执行、来源面板、可视化 | `react/tool-run`、`react/sources`、`styles/features/thinking-activity.css`、`react/intelligent-ui` | 使用真实活动状态；默认收敛公开摘要与结果；只有内容本身需要时使用卡片或独立面板。验收折叠、错误、长内容和动效。 |
| 登录、设置、Library、Projects、Plugins、Scheduled | `react/auth`、`react/settings`、`react/pages`、`react/ui/page` | 页面继承同一基础组件状态，不强行将移动和桌面密度合并；保留不同主题和实际产品功能。 |
| 考试、学习、知识图谱、创作工作区 | `packages/ui/src/{exam,learn,study}`、`react/creation` | 复用共享按钮、卡片、文字和语义状态；专业编辑和数据可视化保留其必要交互，不声称已有同类 ChatGPT 组件。 |

**验收方式：** 表中每个组件族必须覆盖浅色、深色、Philosophy 主题、窄屏、长中文文本、字号调整、键盘焦点、禁用和减少动效（按组件适用性）。本轮完成令牌与共享组件源码改造，浏览器像素验收是独立步骤；不得将源码对照等同于视觉验证。

### 对话操作反馈

- 正文、代码块和智能内容共用剪贴板写入/回退机制。只有实际写入成功才显示成功图标；重复操作不会并发覆盖状态，反馈计时从本次操作完成开始。卸载时清理计时器。
- 代码块操作无论成功或失败都维持幽灵按钮的相同圆角、尺寸和表面，桌面为本地化反馈文字预留空间，手机保持既有 44px 点击目标。无需通过按钮放大表达成功。
- 消息工具栏在菜单展开期间保持可见；菜单触发器不同时显示提示气泡。缩放和弹跳改为颜色或透明度反馈，减少动效时直接切换。历史活动的展开箭头保持同一图形，通过旋转表达方向。
- 本轮不改变输入框布局、虚拟列表、键盘避让和流式输出所有权。

### 输入框与导航连续性

- 明确的换行直接进入多行状态，无需强制读取布局；软换行仅在桌面多行布局时通过私有测量属性使用单行宽度。公开形态类只在真正发生变化时更新，避免观察器收到多余事件。手机仍保持已确认的两行布局。
- 观察输入区和两侧控制栏的尺寸变化，确保模型/推理选项文字变化后重新判断可用宽度。合并同帧的测量请求，始终处理当前编辑器。
- 侧栏同一响应式区间内的调整不触发导航或关闭抽屉；跨断点及程序化更新取消旧的桌面位移动画，保留快速反向时的连续起点。
- 延迟加载菜单保留原触发器引用，取消尚未完成的打开操作时立即失效，忽略输入法组合期间的 Escape/Tab。侧栏操作按压仅反馈颜色，不缩放图标。

### 设置与富媒体

- 设置分类切换（含搜索匹配）提交后重置内容滚动；移动返回仅在最新导航仍有效时恢复分类位置和焦点。快速加载不显示短暂的等待提示，失败重试仍然可用。
- 图片预览以图片身份而非列表位置保持当前选中项；来源列表增删不应打断阅读或缩放。预览期间后台界面不可交互，关闭后恢复原触发器焦点。
- 预览用同一剪贴板机制，复制代理图片地址转换为完整 URL；切换图片时清除对应复制状态，忽略旧图片异步结果。缩放复位按钮始终占据同一位置，100% 时禁用。
- 正文图片的来源胶囊和 favicon 使用独立的控件样式，不继承 Markdown 普通链接和图片的装饰；裁剪容器内保留可见键盘焦点。

### 工具详情与搜索来源

- 工具与聚合详情共用已有内容自适应折叠轨道（0fr → 1fr），展开、收起及快速反向沿同一动效进行；收起时立即禁用内部交互，过渡结束释放详情节点。减少动效或强制颜色模式不保留过渡。触发器始终关联同一个区域 ID，箭头采用旋转而非替换图形。
- 搜索域名胶囊使用原生链接（无有效 URL 的结果仅显示静态标签），支持键盘、浏览器上下文菜单及在新标签页打开；同域名代表页面更新不替换焦点节点。favicon 通过本地代理，按 origin 隔离加载状态，同 origin 页面变化不重新挂载，加载失败保留固定尺寸域名首字母占位。

### 数据与公式

- OpenUI 图表提示框基于真实尺寸约束在绘图区内；长标签换行、色标保持尺寸。图表支持方向键、Home/End、Escape 与触屏选点，键盘读数才主动播报，避免每次鼠标移动触发语音。没有有效数据的已完成图表显示中性空态，不再持续显示生成占位。
- 可排序表格保持同一列标题及焦点，排序标识占据固定宽度；纯数值列（允许缺失值）按末端及等宽数字对齐，过滤后无数据仍保留表头。横向滚动统一采用可见的细滚动条。
- 完成的独立公式可从键盘进入其横向滚动区域，未完成占位不加入 Tab 顺序；富文本中很长的行内公式限制在可用宽度，不把卡片撑出阅读列。
