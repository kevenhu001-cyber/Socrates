# Socrates Web 设计基准

用于实现前选组件、实现后复测。适用范围为生产前端 `frontend-next/`。以[根设计契约](../DESIGN.md)为准，组件归属查[生产组件表](../frontend-next/design/COMPONENTS.md)。本目录记录当前表现、判断依据与待决差异，不新增主题或组件实现。

## 开发时按这个顺序使用

1. 在[六个场景](baselines/README.md)中找到最接近的页面。用相同视口、数据和主题打开原图。
2. 按下表选择现有组件。确认[第一眼应该读到什么](TASTE.md)，保留一个主要任务。
3. 从[主题](../frontend-next/app/theme.css)选择角色。实测像素用于核对结果，避免直接复制成局部 CSS。
4. 按[交互脚本](INTERACTION.md)复测，排除[常见反例](anti-patterns/README.md)。将新旧截图与行为变化放在一起评审。先看[已知差异](audit/README.md)，避免把偏差固化成规范。

## 组件选择

| 要实现的界面 | 优先复用 | 保持的边界 |
| --- | --- | --- |
| 首页、追问 | [ChatPage](../frontend-next/app/features/chat/ChatPage.tsx) 与 [聊天样式](../frontend-next/app/features/chat/chat.module.css) | 编辑器、草稿和工具状态只有一份，首发后移动到阅读区下方 |
| 讲解、代码、公式 | [Transcript](../frontend-next/app/features/chat/Transcript.tsx) 与 [Markdown](../frontend-next/app/features/chat/Markdown.tsx) | 用户提问有气泡，回答直接排在画布上。来源与操作属于当前轮 |
| 目录、空态 | [DirectoryFrame](../frontend-next/app/features/workspace/DirectoryFrame.tsx) 的 DirectoryHeader、DirectorySearch、DirectorySegments、DirectoryRowsSkeleton 和 [EmptyState](../frontend-next/app/ui/EmptyState.tsx) | 整页用 page，侧面板用 panel。资料空间有独立搜索与多选清理逻辑，勿在复用时丢掉 |
| 设置 | [SettingsPage](../frontend-next/app/features/settings/SettingsPage.tsx) | 桌面双栏，手机先目录后详情。返回原项，保留搜索 |
| 指令与浮层 | SDK Button、[IconButton](../frontend-next/app/ui/IconButton.tsx)、ActionHint、Mantine Menu / Modal / Drawer | 图标从[语义图标表](../frontend-next/app/ui/icons.tsx)选。提示不能代替可访问名称。焦点由浮层管理 |

新需求先查[现有 Storybook 示例](../frontend-next/design/ComponentCatalog.stories.tsx)。共用组件的变体放入现有目录，涉及账户与会话数据的状态通过工作区夹具验证。

## 排版与几何

| 场景 | 选择规则 | 本次观察，单位为 CSS px |
| --- | --- | --- |
| 字体 | UI 用 `--sc-font-ui`，中文按 `--sc-font-cjk`，代码用 `--sc-font-mono` | Inter、Noto Sans SC、JetBrains Mono。公式由数学排版器处理 |
| 问候 | 常规字重、平衡换行，以编辑器为中轴 | 桌面 28/36，手机 24/32，均 400 |
| 正文 | `--sc-font-size-body` 与 `--sc-leading-prose`，沿用聊天模块手机覆盖 | 桌面 17/28，手机 16/24。正文列上限 48rem，手机边距 16 |
| 目录 | 标题与主要动作同层，搜索和分区其次 | 三个目录桌面标题 26/31、500，手机 28/34、600。设置手机标题 16/25、600 |
| 间隔 | `--sc-space-1/2/3/4/5/6/8` 对应 4/8/12/16/20/24/32，优先保持父组件的 gap | 图标与文字从 8 起，手机内容边距 16，分组从 24 起。用现有布局负责安全区 |
| 轮廓 | 使用 `--sc-radius-*` | row 8、control 10、panel 12、menu 16、dialog 与 bubble 20、composer 28。首页输入框有 26 的局部覆盖 |
| 图标 | 单行菜单和消息操作 16，顶栏 18，侧栏和双行菜单 20，空态 24 | 命中区单独核对。桌面常用 32/36，手机与粗指针按 44 检查 |

## 色彩与动态

使用 `--sc-canvas`、`--sc-sidebar`、`--sc-panel` 区分画布、导航与工作面。菜单和对话框分别用 `--sc-float`、`--sc-dialog`。正文、说明、时间依次用 `--sc-text`、`--sc-dimmed`、`--sc-faint`。细线用 `--sc-line*`，悬停和选中用 `--sc-hover`、`--sc-active`。动作前景和背景配对使用，成功与失败同时给出文字。保留 Philosophy 主题的独立映射。

动效分按压、状态、浮层、布局和首次出现五类，具体时长见[交互基准](INTERACTION.md)。只对改变的属性做过渡。颜色和时长的历史对照见[参考取证](references/README.md)。
