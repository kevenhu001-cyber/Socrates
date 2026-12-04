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
