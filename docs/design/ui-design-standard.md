# Socrates 统一 UI 设计规范（v5）

**适用范围：** Web SPA（桌面与移动浏览器）。本规范取代 v4；不改变 Android 客户端、API 或产品功能。

**设计目标：** Minimal · Soft · Quiet · Consistent · Fluid · Resilient · Refined。借鉴 ChatGPT 的空间秩序与交互语言，保留 Socrates 品牌和学习场景。ChatGPT 原生与 Web 的截图是视觉参考，不是其内部实现或官方精确尺寸。以下数值是 Socrates 的设计目标，现有 Token 未完成迁移的部分应逐项验证，而非一次性全局覆盖。

**Socrates 自有视觉方向：石墨与书签金。** 阅读区安静，金色只标注当前位置和有意义的首次操作图标。新版共享规则与路由审计见 [本轮设计体系与页面盘点](socrates-design-system-audit-2026-12-06.md)。

## 1. 设计原则

- 内容优先：用留白、对齐、字阶组织信息；能用排版解决的，不加卡片；能用留白解决的，不加分割线。
- 克制的空间层级：画布、侧栏、控件、浮层依明度区分；禁用装饰性渐变、重阴影和无意义描边。滚动边缘渐隐属于功能性遮挡，不是装饰。
- 几何语言：普通行采用小圆角，浮层采用中圆角，连续设置分组和输入框采用大圆角，主要动作采用圆或胶囊。不要把所有元素做成独立卡片。
- 局部强调：色彩只用于主要操作、语义状态、产品图标和必要选中状态；普通导航及文字保持中性。
- 连续体验：加载、失败、焦点、动画、离线和恢复均是设计的一部分；不允许非关键功能阻塞核心交互。
- 单一所有权：遵循 AGENTS.md 的 CSS、React root、状态与 Token 约束；迁移后删除已无消费者的实现，不追加第二套覆盖层。

## 2. 基础设计系统

### 2.1 来源与实现所有权

| 层 | 唯一实现入口 / 所有者 |
| --- | --- |
| Foundation | `packages/theme/src/ui.ts`、`frontend/src/styles/tokens.css` |
| Palette | `frontend/src/styles/themes.css`（最终且唯一活跃调色板） |
| Primitives | `frontend/src/react/ui/v3/`；优先复用已有 Apps SDK UI 适配器及 Base UI 原语 |
| Shared surfaces | `packages/ui/` 的窄子路径；React DOM，保持 DOM-free 包约束 |
| Web patterns | `frontend/src/react/layout/`、`frontend/src/react/ui/page/` |
| Surface CSS | 现有各页面所有者，按 AGENTS.md 与 surface lint 执行 |
| Motion | 现有 motion Token 与 `frontend/src/styles/polish/motion.css` |
| Recovery | 现有 boot registry、page loader、ErrorBoundary 和重试入口 |

禁止引入并行 UI 库、第二套主题变量、React Native shim 或全局重置样式；生成 Token 由脚本更新，不手工编辑生成文件。优先使用现有语义类和 CSS 变量。新增语义别名须指向已有角色，不复制原始颜色。确需新的品牌色角色时，仅在 canonical palette 定义，并验证浅、深色对比。

### 2.2 色彩与表面

下表为参考目标，不是直接写进组件的颜色值。原生截图纯黑背景与 Web 近黑背景需要区分：Web 使用自身画布，不机械照搬原生纯黑。

| 角色 | 深色参考 | 浅色参考 | 现有消费入口 |
| --- | --- | --- | --- |
| 画布 | #0e0e0e | #ffffff | `--ui-bg-page` |
| 侧栏 | #171717–#212121 | #f7f7f7 | 侧栏所属 palette 角色 |
| 交互面 | #212121 | #f4f4f4 | `--ui-bg-surface` / `--ui-bg-control` |
| 分组与浮层 | #303030 | #f3f3f3 / #ffffff | `--ui-bg-raised` |
| Hover / pressed | 轻微明度变化 | 轻微明度变化 | `--ui-fill-hover` / `--ui-press-tint` |
| 主文字 | #ededed–#ffffff | #171717 | `--ui-text-primary` |
| 次文字 | #afafaf | #5d5d5d | `--ui-text-secondary` |
| 分隔线 | 低对比发丝线 | 低对比发丝线 | `--ui-border-subtle` |

主动作消费现有 action Token；不得把蓝色硬编码进业务组件。文本与控件状态遵循 WCAG AA；不能仅靠颜色表达状态。头像、插件品牌图标和状态提示可保留必要色彩。

### 2.3 几何、间距和排版

| 角色 | 目标 | 现有 Token / 约束 |
| --- | --- | --- |
| 紧凑行 | 8–10 px 圆角 | row / sidebar-row |
| 常规控件、浮层 | 12 px | control / popover |
| 大型浮层 | 16 px | dialog |
| 连续设置分组、输入框 | 24–28 px | 复用现有 card / composer Token（按所属表面） |
| 胶囊、圆形按钮 | 完全圆角 | pill |
| 桌面控件 | 32 / 36 / 40 px 按所属表面 | 现有 sizing ladder |
| 移动点击区域 | 至少 44 px；设置行建议 52–56 px | touch Token |
| 间距 | 4、8、12、16、24、32 px 语义阶梯 | 现有 space Token |

文字以现有 Inter / PingFang SC / Noto Sans SC 字栈为基础。欢迎语 24–28 px、页面标题 18–20 px、设置/导航 14–16 px、说明 12–14 px；400/500/600 为常用字重。长正文维持舒适行高，中文换行、英文长模型名、系统字号放大均不得产生横向滚动。图标优先现有 Icon 适配器与官方资源，统一视觉重量、尺寸、对齐和可访问名称；品牌标志不强制单色。

## 3. 组件合同

下表区分已有实现与后续需要收敛的模式，不能把规划组件视为已经实现。

| 组件 / 模式 | 合同 | 当前入口 |
| --- | --- | --- |
| Button / IconButton | 主次、危险、禁用、忙碌、焦点；原生按钮语义 | ui/v3/button |
| Input / Select / Switch | 标签、值、错误、键盘、焦点恢复 | ui/v3、PreferenceSelect |
| SettingsRow | 左标签/说明/可选图标，右控件；不嵌套交互按钮 | layout/SettingsRow |
| SettingsGroup | 连续的设置行；移动端由 SettingsSection body 唯一绘制大圆角表面，Group 不重复绘制边框；桌面保持扁平 | layout/SettingsGroup |
| SettingsSection | 标题、描述、操作和 body；说明可置于分组外 | settings/SettingsSection |
| PageSearchField / PageTabs / PageEmptyState | 统一搜索、筛选与空态 | ui/page |
| Sidebar | 单一导航状态、独立历史滚动、固定底部操作、焦点恢复 | packages/ui/shell、sidebar service |
| Overlay / menu | 贴近锚点、碰撞避让、Esc 与焦点恢复、可逆过渡 | 复用现有浮层原语，逐项迁移 |
| Loading / recovery | 稳定尺寸、局部失败、可重试，保留已渲染内容 | boot registry、page loader、ErrorBoundary |
| Activity / result | 过程行无框；结构化结果有必要容器；不暴露 JSON | 现有 turn / tool-run 组件 |

新增设置页优先组合 SettingsSection → SettingsGroup → SettingsRow；复杂编辑器保持原有独立布局，不强行装入行分组。新增组件先查找现有实现，再扩展有限变体；不增加同义组件。

### 3.1 菜单与锚定浮层交互契约

所有通用锚定菜单统一经过 `DeferredMenu` / `FoundationMenu`：

- Base UI 负责菜单语义、键盘导航、焦点管理、Escape / 外部指针关闭与视口碰撞定位；Socrates 负责表面样式和动效。
- 触发器必须是可聚焦的原生按钮，并公开 `aria-haspopup`、`aria-expanded` 和 `aria-controls`。
- 禁止为同类菜单重复编写文档级事件监听、方向键循环和手工视口坐标计算。
- 菜单运行时按需加载；预加载不得替换当前聚焦的触发器。
- 所有菜单遵循统一的进入/退出时钟，并尊重 `prefers-reduced-motion`。

## 4. 页面母版

- 移动侧栏：顶部品牌与搜索，主功能入口按频率排列，历史列表单行省略，状态点克制，底部固定新建与头像；桌面保留紧凑导航。历史长列表独立滚动，移动抽屉支持遮罩、焦点恢复与安全区。
- 移动设置：居中标题、圆形返回，连续大圆角分组、内部细线，详情页右值左标签，说明在组外；底部搜索不遮挡内容。桌面采用 188px 导航栏与紧凑双栏，设置页面样式归属 `features/settings-page.css`，浮层化属于后续独立改造，不破坏当前导航。
- 聊天：欢迎语与输入框为主视觉；工具菜单贴近输入框、模型选项紧凑；移动键盘和 visualViewport 变化不导致输入框不可用。不得新增未实现功能或假模型。
- 插件、文件：轻量列表、对齐的图标与标题、次级描述，搜索和筛选共享页面原语；不用每项独立卡片。
- 任务：空态说明及可行动模板；仅模板使用轻量轮廓，不用厚阴影。
- 工具过程：默认折叠历史过程，只保留必要活动提示；结构化结果与日志分离。原始异常仅进入诊断渠道。

## 5. 动效合同

沿用现有 80ms micro、150ms fast、220ms normal、150ms exit；侧栏现有 200ms FLIP 是允许的表面专用实现。优先现有 ease-out Token，避免过冲和弹跳。参数是 Socrates 标准，不宣称 ChatGPT 内部数值。

- 仅对实际变化做 transform / opacity，几何一次提交；不在流式 token 上反复播放入场。
- 快速开合、反转、路由竞争均保持视觉连续，动画结束不得成为业务正确性的前置条件。
- 尊重 prefers-reduced-motion 与 forced-colors。保持键盘焦点、触摸命中和滚动位置。
- 同一进行中状态只显示一种持续活动提示；无装饰性循环动画。

## 6. 加载与稳定性合同（P0）

- 静态壳 → 认证确认 → 核心交互 → 独立按需模块。认证未确认不得展示私人数据；CSRF 未就绪不得绕过写保护。
- 关键请求有界超时；配置、插件、设置、知识库等非关键项不得串行阻塞核心 UI。区分未登录与暂时网络不可达。
- 每个异步边界有 idle/loading/ready/error/retrying 状态，保留已显示内容和草稿；过期响应不得覆盖新路由或会话。
- 短请求避免骨架闪烁；长请求使用同尺寸局部骨架，失败提供可操作的重试；禁止永久 Loading、全屏白屏和原始异常文字。
- 仅对幂等的瞬时错误有限重试，采用退避；写请求须有幂等保障。模块运输错误与执行异常分开处理；部署版本失配使用有界恢复，不能无限刷新。
- SSE 按既有事件重放机制恢复，避免重复消息或工具执行；错误报告不包含凭证或敏感业务内容。
- 维持现有 boot、root 所有权和部署事务契约；不为 UI 重构破坏鉴权、CSP 或 Android API。

## 7. 质量门禁与迁移顺序

每个 PR 保持小范围迁移，先复用组件，后迁移页面；不声称仅修改规范即可完成全站一致性。

| 阶段 | 交付 |
| --- | --- |
| A | 本规范、组件合同、SettingsGroup 首批接入 |
| B | P0 启动、加载失败、版本更新与弱网恢复 |
| C | 设置、侧栏、菜单、输入框的视觉收敛 |
| D | 插件、文件、任务、工具状态统一 |
| E | 双主题视觉基线、性能和故障注入验证 |

检查桌面与 320/390/400px 移动视口、明暗主题、中英文、字号放大、键盘焦点、快速开合、减少动效、慢网、离线、404 chunk、配置超时与 SSE 中断。现有 Playwright required / visual 分层、lint、typecheck、build 不能降级。建议 Core Web Vitals 目标 LCP ≤ 2.5s、INP ≤ 200ms、CLS ≤ 0.1（真实用户 p75，非现状测量）。未运行的检查必须在 PR 中明确标注。

### 评审必答

1. 是否复用了已有 Token 和组件？
2. 是否移除了重复实现，而非增加覆盖层？
3. 明暗主题与移动端是否保持同一设计语言？
4. 失败、弱网和快速切换时是否仍可操作？
5. 是否有相应的自动化测试和视觉证据？

## 8. 参考资料

- [OpenAI Apps SDK UI](https://github.com/openai/apps-sdk-ui)：基础组件参考，不是 ChatGPT 完整前端。
- [OpenAI UI Guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines)：设计原则。
- [Vite load error handling](https://vite.dev/guide/build.html#load-error-handling)：部署模块恢复。
- 本次用户提供的十张 ChatGPT 移动 Web 与原生 App 截图：视觉参考；未将包含账户信息的截图提交仓库。
- [工程约束](../../AGENTS.md)；[UI 架构](../architecture/ui-structure.md)。
