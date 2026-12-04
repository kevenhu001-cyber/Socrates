# Socrates UI 精致化与系统化改版计划

> 基线：`1fd309a61` + 当前工作区第一版实现（模型选择器与设置页）。
> 视觉参照：用户提供的 ChatGPT iOS 设置截图（分组内嵌卡片、底部搜索、圆形返回、行末值 + 箭头）。
> 范围：已登录 Web SPA（桌面 1440×900、手机 390×844）。首批只做**模型选择器**与**设置页**，随后把这套语法推广到其余表面。Android 与营销站不在本批。

## 0. 一句话方向

**Grouped Insets（分组内嵌）+ Ink-first（墨色优先）。**

- 设置项放进**大圆角、无边框、靠色调分层**的分组卡片；卡片内部用发丝线分隔行，行末只放“当前值 + 箭头”或一个主要控件。
- 选中态用**墨色文字 + 细强调标记 / 勾选**表达，不再用大面积蓝色填充；蓝色只留给链接、开关、勾选和焦点。
- 按钮、分段控件、输入框从“胶囊化”收敛为 **10–12px 圆角**；胶囊只留给状态 chip、头像和发送圆盘。
- 字号建立 6 级角色（页面标题 / 分组标题 / 行标题 / 正文 / 说明 / 微标签），配合 4px 间距网格；桌面卡片 16px 圆角、56px 行高，手机卡片 24–26px 圆角、64px 行高，语法一致、密度不同。
- 模型选择器与设置页共用同一套 `GroupCard / GroupRow / GroupLabel / Segmented / Panel` 原语，不再各写一套控件外观。

这套方向不是“换一层皮”，而是把当前散落在 `chat-config`、`settings-page.css`、`ProviderRow`、`SettingsRow` 里的四五套控件语法收敛成一套。参考截图提供的是**分组列表的秩序**，不是 ChatGPT 的品牌、图标或文案；Socrates 保留自己的字体、主题与功能结构。

---

## 1. 现状诊断

### 1.1 截图证据

当前工作区第一版的实测截图（`frontend/test-results/`）：

| 状态 | 文件 | 主要问题 |
| --- | --- | --- |
| 桌面模型面板 | `model-picker-desktop.png` | 选中行同时有蓝色底、蓝色描边（焦点环）和蓝色勾选；分段控件整块实心蓝；面板 12px 圆角与行 8px 圆角、按钮胶囊混用 |
| 桌面设置 · 模型 | `settings-models-desktop.png` | 40px 级大标题；蓝色浅底“当前模型”卡；白色胶囊保存按钮孤立悬浮；服务商行、图片字段、危险区各用一套表面 |
| 手机设置索引 | `settings-index-mobile.png` | 本应是分组卡片，实际是透明行列表；圆角 12px；搜索在顶部；颜色模式是一整块深色分段控件 |
| 手机模型面板 | `model-picker-mobile.png` | 面板与输入区直接相接；分组标题、行、分段控件的间距不统一；蓝色选中块过重 |
| 手机供应商编辑 | `settings-provider-mobile.png` | 返回是内容区里的一行文字；输入框焦点环粗且亮；红色“移除”胶囊、白色保存胶囊、描边“切换内置”三种按钮并排 |
| 桌面首页（对照） | `docs/design/assets/chatgpt-alignment/04-dark-home-after.png` | 首页本身已经克制、干净；说明问题不在整体气质，而在模型/设置这两块没有继承同一套语法 |

### 1.2 六个系统性问题

1. **选中态三重叠加。** 当前模型行同时使用 `--ui-accent-action` 12% 底色、焦点描边和蓝色勾选；设置导航用 13% 蓝色底 + 半粗字；分段控件用实心蓝块。每一处都在抢注意力，面板整体读起来是“蓝色控件集合”，而不是“当前选择”。
2. **形状没有阶梯。** 菜单 12px、菜单行 8px、模型图标底 8px、按钮 `pill`、输入 12px、设置卡 12px、危险区 12px、手机身份卡 12px、手机分组行 0px。同一屏出现五六种圆角关系，却没有“越大越外、越小越内”的规则。
3. **字号跳跃。** 设置桌面标题用 `--ui-font-size-3xl`（约 34px），下一级分组标题 15px；说明文字 11–13px，行标签 13px。层级靠“特别大”和“特别小”制造，中间缺少 20–24px 的过渡，阅读节奏断掉。
4. **卡片语法混杂。** 桌面设置里同时存在：无边框平面行、1px 描边服务商行、蓝色浅底摘要卡、红色描边危险区、独立图片字段。每种都合理，但放在一页就没有“分组”的统一预期。
5. **信息架构被控件淹没。** “模型与语音”一屏同时承担：当前模型、外部 API 开关、服务商列表、保存、切换内置、图片模型、语音语言、危险操作。保存按钮出现在列表之后、其余设置之前，作用域不明确；“切换内置”与“保存服务商”并排，主次不清。
6. **同一控件多套实现。** `SettingsRow`（Tailwind、52px）、`.settings-choice`（52/56px）、`ProviderRow`（自定义）、`ModelsPreferenceSections`（Field + Input + Button）、`PageTabs`（SDK SegmentedControl）各自定义高度、字号、边框和间距。改一处视觉，要改五处 CSS。

### 1.3 参考截图拆解

用户提供的 ChatGPT iOS 设置截图，可量化的语法：

| 维度 | 参考表现 | 当前实现 | 目标 |
| --- | --- | --- | --- |
| 卡片 | 约 26px 圆角，纯色填充，无描边，卡片间距 24–32 | 12px 圆角 + 1px 描边 + 半透明混色 | 桌面 16px / 手机 24px，纯色填充，无描边 |
| 行高 | 约 64px，文字 17px | 52–56px，文字 14–16px | 桌面 56px / 手机 64px |
| 行末 | 当前值（次级色）+ 细箭头 | 开关、胶囊按钮、分段控件混排 | 值 + 箭头为主；需要即时调节时才放控件 |
| 分组标题 | 13px 次级色，16px 左缩进，在卡片上方 | 11–15px 不等，桌面/手机两套 | 统一 12–13px，卡片上方 |
| 说明文字 | 13px 次级色，在卡片下方 | 时而在上、时而在下、时而省略 | 统一在卡片下方 |
| 分隔线 | 1px，从文字列开始，不到卡片边缘 | 全宽或省略 | 从文字列开始 |
| 顶部栏 | 44px 圆形填充返回、17px 居中标题 | 44px 描边圆 + 居中标题 | 44px 圆形填充返回、居中标题 |
| 搜索 | 52px 胶囊，底部悬浮，16px 边距 | 顶部 52px 方角输入框 | 手机底部悬浮；桌面留在导航栏顶部 |
| 强调色 | 仅用于链接、开关、勾选 | 大面积蓝色底 | 只做信号 |

### 1.4 现有守卫与基线

实施时必须继续满足：

- `frontend/scripts/css-debt.baseline.json` 当前：`hexColor 0`、`literalRadius 0`、`literalFontSize 0`、`idSelector 59`、`keyframes 45`、`important 22`。新增样式只能用 token，不能把这些数字推高。
- `lint:surface-ladder`：每个主题仍是四级背景阶梯，不引入第二种灰阶或纯黑画布。
- `lint:button-sizes`、`lint:shadcn`、`lint:button-primitive`、`lint:attribute-liveness`、`lint:ui-entry` 继续通过。
- 现有 `topbar-model-switcher.spec.mjs` 与 `settings-modal.spec.mjs` 里有几何断言（面板 344px、圆角 12px、触发区 36px 等）。改版会**有意改变布局合约**，因此要同步改断言与截图，不是“改到测试通过”。

---

## 2. 目标设计系统

### 2.1 原则

1. **一个分组，一张卡。** 相关行放在同一张卡里；卡与卡之间用 24–32px 空白分隔，不用边框、不用嵌套卡。
2. **一行一件事。** 行标题在左，当前值 / 控件在右；说明在同一行标题下方，或在整张卡下方。超过一个主要动作就拆行。
3. **色调做层级，线条做边界。** 卡靠背景色差浮起；卡内只用发丝线分隔；输入框靠填充色 + 焦点环，不靠常驻描边。
4. **墨色优先。** 主文字、主按钮、当前导航使用墨色；蓝色只出现在可交互信号（链接、开关开启、勾选、焦点）。
5. **桌面与手机同语法、不同密度。** 桌面 16px 卡 / 56px 行 / 232px 导航；手机 24px 卡 / 64px 行 / 16px 页边距。不把手机的 64px 行高搬到桌面，也不把桌面的两栏塞进手机。
6. **动效只解释空间关系。** 面板 140ms 渐显 + 2px 位移；分段滑块 160ms；卡片不缩放；减少动效直接切换。

### 2.2 令牌调整（`frontend/src/styles/tokens.css`）

只新增语义令牌，不在组件里写字面值：

| 令牌 | 用途 | 初始值 |
| --- | --- | --- |
| `--ui-radius-control` | 输入、按钮、分段、下拉 | 10px（当前 12px） |
| `--ui-radius-panel` | 浮层、模型面板 | 16px |
| `--ui-radius-group` | 桌面设置卡 | 16px |
| `--ui-radius-group-mobile` | 手机设置卡 | 24px |
| `--ui-radius-sheet` | 手机底部面板 | 24px |
| `--ui-button-radius` | 主/次/幽灵按钮 | `var(--ui-radius-control)`（不再是 pill） |
| `--ui-segment-radius` | 分段控件 | `var(--ui-radius-control)` |
| `--ui-select-radius` | 下拉触发器 | `var(--ui-radius-control)` |
| `--ui-group-bg` | 设置卡背景 | 浅色 `var(--ui-bg-panel)`；深色 `var(--ui-bg-surface)` |
| `--ui-group-bg-hover` | 卡内行悬停 | `color-mix(in srgb, var(--ui-text-primary) 5%, var(--ui-group-bg))` |
| `--ui-group-divider` | 卡内发丝线 | `var(--ui-border-subtle)` |
| `--ui-settings-row-height` | 桌面行高 | 56px |
| `--ui-settings-row-height-mobile` | 手机行高 | 64px |
| `--ui-settings-label-size` | 分组标题 | `var(--ui-font-size-sm)` |
| `--ui-settings-body-size` | 行标题 | `var(--ui-font-size-md)` |
| `--ui-text-page-title` | 页面标题 | `var(--ui-font-size-2xl)` |
| `--ui-text-group-title` | 分组标题 | `var(--ui-font-size-sm)` |
| `--ui-text-row-title` | 行标题 | `var(--ui-font-size-md)` |
| `--ui-text-row-desc` | 行说明 | `var(--ui-font-size-sm)` |
| `--ui-text-micro-label` | 微标签 / 角标 | `var(--ui-font-size-xs)` |
| `--ui-shadow-panel` | 浮层阴影 | 现有 `--ui-shadow-popover` 收敛为更柔的一档 |
| `--ui-duration-panel` | 面板进入 | 140ms |
| `--ui-duration-segment` | 分段滑块 | 160ms |

`themes.css` 只做角色映射，不新增调色板：`--ui-group-bg` 在 `socrates` 深色取 `--ui-bg-surface`、浅色取 `--ui-bg-panel`；`philosophy` 跟随其羊皮纸阶梯取对应 `--ui-bg-panel` / `--ui-bg-surface`。这样 `lint:surface-ladder` 仍只看到原有四级，不引入第二套灰阶。

### 2.3 共享原语（新建 / 收敛）

放在 `frontend/src/react/ui/page/`（与 `PageSearchField`、`PageTabs` 同层），只导出窄入口，避免 forwarding shim：

| 原语 | 职责 | 替换 |
| --- | --- | --- |
| `GroupCard` | 一张分组卡的容器：圆角、背景、可选标题/说明、无描边 | `.settings-section` 的卡片分支、`.settings-model-summary`、`.provider-nav-item` 外壳 |
| `GroupRow` | 56/64px 行：`leading`、标题、说明、`value`、`control`、`chevron`、`onClick` | `SettingsRow`、`.settings-choice`、`ProviderList` 行、`.provider-nav-item` |
| `GroupLabel` | 卡上方的 12–13px 分组标题 | `.settings-index-group-label`、`.settings-pane-eyebrow` |
| `GroupHint` | 卡下方的说明文字 | `.settings-section-heading > p` 的手机分支 |
| `Segmented` | 32/36px 静谧分段：轨道填充、选中 thumb 为表面色 + 微阴影，选中文字用墨色而不是蓝底白字 | `PageTabs` 在模型面板/设置中的用法 |
| `Panel` | 浮层容器：16px 圆角、柔和阴影、可选 header/footer、无硬描边 | `.chat-config-pop`、`.composer-tools-menu` 的外壳 |
| `SettingsPageHeader` | 桌面 56px 页头 / 手机 44px 圆形返回 + 居中标题 | `AccountPageHeader`、`SettingsPaneHeader` 的重复部分 |
| `Button` 语法收敛 | 主 / 次 / 幽灵 / 危险 / 链接五档；桌面 36、手机 44；10–12px 圆角 | 当前 `pill` 默认、`outline` 胶囊、白底主按钮 |

行为约束：原语只负责几何与状态，不接管业务保存、草稿、焦点归还；这些仍由 `ChatConfiguration`、`settings.service`、`ProviderList` 现有逻辑持有。

### 2.4 主题与无障碍

- 浅色：页面 `#ffffff`，卡 `--ui-bg-panel`（`#f2f2f2`）；深色：页面 `#0e0e0e`，卡 `--ui-bg-surface`（`#292929`）。不改成参考图的纯黑画布，保留现有阶梯。
- Philosophy 主题用其羊皮纸 `--ui-bg-panel` / `--ui-bg-surface`，不写死暖色。
- 选中 / 勾选 / 开关的对比度按 `lint:focus-ring` 与现有主题对比测试；焦点仍用 `--ui-focus-shadow` 的双层内嵌环，不新增外描边。
- 手机 64px 行高与桌面 56px 行高都满足 44px 触控；开关本身 44×26，命中区 44px。

---

## 3. 模型选择器

### 3.1 桌面

```
┌─ 触发器（36px，无边框，hover 才有填充）──────────────┐
│ [provider mark 18]  First model   中   ⌄             │
└──────────────────────────────────────────────────────┘
        │
        ▼
┌─ 面板 380px，16px 圆角，无描边，soft shadow ─────────┐
│  模型                                                │
│  ┌────────────────────────────────────────────────┐  │
│  │ [mark] Beagle                         ✓        │  │
│  │ [mark] First model                    ✓        │  │
│  │ [mark] Second model                            │  │
│  └────────────────────────────────────────────────┘  │
│  回答偏好                                            │
│  ┌────────────────────────────────────────────────┐  │
│  │ 思考强度      [ 立即 | 低 | 中 | 高 ]           │  │
│  │ 速度          [ 标准 | 快速 ]                   │  │
│  └────────────────────────────────────────────────┘  │
│  中 · 在速度与推理深度之间平衡                        │
│  ┌────────────────────────────────────────────────┐  │
│  │  ⚙  管理模型                                ›   │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
```

- **触发器**：36px 高，去掉 1px 边框和“名称 / 状态”之间的竖分隔线；`ProviderMark` 18、模型名 14/500、状态 12 次级色、chevron 14 三级色。长名称截断，完整名称进入 `aria-label`。手机隐藏状态，只留 `mark + 模型名 + chevron`。
- **面板**：380px 宽（当前 344），16px 圆角，背景 `--ui-bg-panel`，卡内用 `--ui-bg-surface` 分组；外层无描边，阴影比现在更柔。面板内边距 8px，分组之间 16px。
- **模型组**：行高 52px；图标裸放 20px，不再套 32px 方底；选中行只加 `--ui-bg-selected` 的轻填充 + 右侧 16px 勾选（`--ui-link`），不加蓝色边框。行说明用小字 12px 次级色。
- **回答偏好组**：两行，行高 52px；左侧标签 13px，右侧 `Segmented` 32px 高、静默轨道、选中 thumb 为 `--ui-bg-surface` + 1px 阴影、文字墨色。下方一条 12px 动态说明，随当前档位变化（例如“中 · 在速度与推理深度之间平衡”）。
- **底部管理**：单独一张卡或一条行，48px，齿轮 16 + “管理模型” + chevron；不再用分隔线在面板中间切一刀。
- **搜索**：仅在模型数 > 6 时出现；36px 填充式搜索框，圆角 10px，位于“模型”标题下方。
- **焦点**：打开后焦点落在当前模型；方向键移动、Enter 选择、Escape 关闭并归还触发器焦点；保留现有 roving tabindex。

### 3.2 手机

- 触发器在输入区左侧，32px chip：`mark 16 + 模型名 14/500 + chevron 12`；不再显示“· 高”，思考强度在面板里读。
- 面板改为**底部 sheet**：距底 8px，左右 12px，顶部 24px 圆角，顶部 20×4 拖拽条，内边距 16px，底部安全区。内容与桌面同构：模型组、回答偏好组、说明、管理行。
- 打开时输入区保持原位，草稿与焦点不丢；键盘弹出时 sheet 随可视区域上移，仍保留 8px 间距。若 sheet 遮挡编辑器，退回现有“紧贴输入区上方”的定位，但保留同一内容结构。
- 选中行 56px（手机），分段项 44px 触控；长模型名允许两行，不截断到不可读。

### 3.3 行为与验收

- 保存时机不变：模型切换立即生效；思考强度、速度沿用现有保存语义。
- 路径验收：入口 → 切换模型 ≤ 2 次操作；入口 → 调整常用答案偏好 ≤ 2 次操作。
- 边界：仅内置 Beagle、多个外部服务商、极长名称、搜索无结果、模型不支持某项能力。
- 更新 `frontend/e2e/topbar-model-switcher.spec.mjs` 的几何断言（380px、16px、行高）与截图；保留键盘、焦点归还、草稿、手机定位等行为断言。

---

## 4. 设置页

### 4.1 桌面：两栏工作页

```
┌─ 设置 ──────────────────────────────────────────── ✕ ─┐ 56
├──────────────┬────────────────────────────────────────┤
│ 搜索设置      │  模型与语音                            │
│              │  管理当前模型、服务商与媒体偏好。        │
│ 偏好设置      │                                        │
│  常规         │  当前模型                              │
│  显示         │  ┌──────────────────────────────────┐  │
│  个性化       │  │ [mark] First model    当前模型  管理│  │
│  通知         │  └──────────────────────────────────┘  │
│ 模型与服务    │                                        │
│  模型与语音   │  模型服务商                            │
│  应用与连接   │  ┌──────────────────────────────────┐  │
│ 数据与账户    │  │ 使用外部 API             [switch] │  │
│  数据管理     │  │ [mark] First model    当前模型  › │  │
│  账户         │  │ [mark] Second model             › │  │
│              │  │ ＋ 添加服务商                     │  │
│              │  └──────────────────────────────────┘  │
│              │                                        │
│              │  图片与语音                            │
│              │  ┌──────────────────────────────────┐  │
│              │  │ 图片模型      gpt-image-1     ›   │  │
│              │  │ 识别语言      自动            ˅   │  │
│              │  └──────────────────────────────────┘  │
│              │                                        │
│              │  危险操作                              │
│              │  ┌──────────────────────────────────┐  │
│              │  │ 清除 API 设置         [红色文字] │  │
│              │  └──────────────────────────────────┘  │
│              │  ┌─ 未保存的更改 ────────────────────┐  │
│              │  │                  [保存服务商]     │  │
│              │  └──────────────────────────────────┘  │
└──────────────┴────────────────────────────────────────┘
```

- **页头**：56px；左侧“设置”15/600，右侧 32px 幽灵关闭；去掉 `--ui-font-size-3xl` 大标题。内容页的标题改为 24/600（`--ui-text-page-title`），下方一条 14px 说明。
- **左栏**：232px；顶部 36px 搜索框（填充式、10px 圆角、无描边）；分组标题 12px 次级色；分类行 36px、8px 圆角、图标 18、文字 14；选中态为轻填充 + 左侧 2px 墨色/强调条 + 文字 500，不再整行蓝底。
- **内容列**：最大 720px，页边距 32px；每张卡 16px 圆角、无边框、`--ui-group-bg`；卡内行 56px；卡与卡之间 28px；分组标题在卡上方，说明在卡下方。
- **当前模型**：不再是蓝色浅底卡，改成一张普通分组卡里的一行：mark 24、名称 15/600、右侧“当前模型”12 次级 + “管理”文字按钮。状态只写一次。
- **服务商**：一张卡：第一行“使用外部 API”开关；下面是每家服务商一行（mark、名称/模型 ID、状态、chevron）；最后一行“＋ 添加服务商”。未开启外部 API 时，卡内只保留开关 + 一行说明，服务商行隐藏，不做半透明折叠。
- **图片与语音**：一张卡，两行；图片模型行右侧是值 + chevron，点开进入编辑；语音语言行右侧是下拉值。不再把输入框和“同步”按钮并排塞在页面里。
- **危险操作**：一张普通卡，标题用危险色；行内是说明 + 红色文字按钮，不再是红色描边大盒子。
- **保存条**：内容底部 sticky；仅在有未保存更改时出现，左侧“未保存的更改”12px 次级，右侧主按钮 36px、墨色底、10px 圆角。保存范围仍提交全部可编辑配置。
- **供应商编辑**：变成独立的详情视图（同页替换），顶部返回行 + 服务商名；字段按“身份 / 连接 / 高级设置”分组卡组织；高级选项默认折叠；删除服务商移到页面底部危险操作卡，不再放在字段卡里。

### 4.2 手机：索引 + 详情

索引页严格采用参考截图的分组卡片：

```
┌  ‹        设置        ⓘ ┐  44px 圆形返回 + 居中 17/600
│                        │
│  ┌──────────────────┐  │
│  │ (AH) 账户   Alex ›│  │  64px，头像 40
│  │      切换账户     ›│  │
│  └──────────────────┘  │
│                        │
│  ┌──────────────────┐  │
│  │ ⚙ 常规          › │  │
│  │ ▤ 显示          › │  │
│  │ ✦ 个性化        › │  │
│  └──────────────────┘  │
│                        │
│  ┌──────────────────┐  │
│  │ ◈ 模型与语音    › │  │
│  │ ⬡ 应用与连接    › │  │
│  └──────────────────┘  │
│                        │
│  ┌──────────────────┐  │
│  │ 数据管理        › │  │
│  └──────────────────┘  │
│                        │
│  ┌──────────────────┐  │
│  │ 🔍 搜索设置       │  │  52px 胶囊，底部悬浮
│  └──────────────────┘  │
└────────────────────────┘
```

- **卡片**：24px 圆角、纯色填充、无描边；卡与卡 24px；页边距 16px；分组标题 13px 次级色，16px 缩进，在卡上方；说明 13px 在卡下方。
- **行**：64px，图标 24（1.5px 线），标题 16/400，行末值 16 次级色 + 18px chevron；分隔线 1px，从文字列开始。
- **顶部**：返回 44px 圆形填充（`--ui-group-bg`），标题 17/600 居中；右侧可放信息按钮。
- **搜索**：52px 胶囊固定在底部安全区上方，16px 边距，背景 `--ui-group-bg`；内容滚动时从下方穿过，底部留出 88px padding，避免最后一行被遮住。搜索时分类列表滚动到匹配项。
- **颜色模式**：从整块分段控件改为一行“颜色模式  深色  ›”，点开底部三选项 sheet；与参考的“外观 系统 ˅”一致。桌面显示页仍保留即时分段。
- **详情页**：同样 24px 卡片；页头返回 + 分类名；保存条固定在底部安全区上方（仅 dirty 时出现）；键盘弹出时保存条随之上移。
- **模型与语音详情**：按“当前模型 / 服务商 / 图片与语音 / 危险操作”四张卡组织；服务商行点击进入独立编辑视图；返回恢复列表滚动位置和焦点。
- **供应商编辑**：顶部圆形返回 + 服务商名；字段卡内输入 44px、填充式、无描边；焦点用内嵌双环；删除放在底部危险卡；保存条固定底部。

### 4.3 其余设置分类

本轮把“显示 / 常规 / 模型与语音”作为三种样板：

- **索引**：分组卡片 + 行末值 + 箭头。
- **显示**：普通偏好行，右侧值 / 开关 / 分段；循环、字号、宽度等用同一行语法。
- **模型与语音**：列表 + 复杂表单 + 危险操作。

其余分类（个性化、通知、应用与连接、数据管理、账户）只做结构套用：删掉各自的一次性卡片、边框、字号，改用 `GroupCard / GroupRow / GroupLabel / GroupHint`；不改业务逻辑、保存时机和路由。

---

## 5. 系统推广（后续批次）

这批不把全站一次改完，但方向和落点写清楚，避免下一轮又起一套语法：

| 批次 | 表面 | 变化 | 验收 |
| --- | --- | --- | --- |
| 2 | 侧栏、首页、顶栏 | 侧栏选中行改为轻填充 + 2px 强调条；顶栏模型 lockup、模式切换、图标动作统一 36px 与 10px 圆角；“新聊天”成为侧栏主按钮 | `e2e/sidebar-nav`、`e2e/theme-system` 之一；首页截图 |
| 3 | 输入区、对话正文 | 输入框/工具按钮去掉多余描边；正文保持阅读列；工具结果、来源、思考活动用同一组“卡内行”语法，不再每类一套边框 | `e2e/chat-send` 或 `e2e/streaming-render`（择一） |
| 4 | Library / Projects / Plugins / Scheduled | 页头 24、搜索 36、筛选与动作右侧对齐；列表/网格卡统一圆角与空态；空态只保留一个主行动 | 对应页面截图 + 最相关 `test:one` |

推广时只允许“把新原语接进去”，不允许复制 `.settings-page` 的局部 class 或在业务页再写一套卡皮肤。

---

## 6. 实施顺序与 PR 切分

### Phase A · 系统层（先合，不改变功能）

- `frontend/src/styles/tokens.css`：新增 2.2 表中的语义令牌；把按钮/分段/下拉的圆角从 pill 收敛到 10px。
- `frontend/src/styles/themes.css`：把 `--ui-group-bg` 映射到现有梯级；不改四级背景值。
- 新建 `frontend/src/react/ui/page/` 下的 `GroupCard`、`GroupRow`、`GroupLabel`、`GroupHint`、`Segmented`、`Panel`；更新 `Button` 的尺寸/圆角语法。
- `docs/architecture/design-system.md`：加入“Grouped Insets”语法、桌面/手机密度表、令牌所有权。
- 验收：`npm run typecheck`；`npm run lint:css-debt`；`npm run lint:surface-ladder`；相关守卫（`lint:button-sizes`、`lint:shadcn`、`lint:attribute-liveness`）。

### Phase B · 模型选择器（第一个可见里程碑）

- `packages/ui/src/shell/TopBar.tsx`：trigger 去掉边框、分隔线，调整 mark/名称/状态/chevron 的层级。
- `frontend/src/react/topbar/TopBar.tsx`：传入新的 status/mark 组合，手机隐藏状态。
- `frontend/src/react/chat-configuration/ChatConfigurationPanels.tsx`：用 `GroupCard` + `GroupRow` + `Segmented` 重写模型组、回答偏好组、管理行。
- `frontend/src/react/chat-configuration/ChatConfiguration.tsx`：面板宽度 380、16px 圆角、无描边；底部 sheet 定位。
- `frontend/src/styles/components/menu.css`：删除 `.chat-config-*` 的旧皮肤，只保留布局/滚动/定位；视觉全部走原语。
- `frontend/e2e/topbar-model-switcher.spec.mjs`：更新几何断言与截图；保留行为断言。
- 验收：`npm run typecheck`；`npx playwright test --config=playwright.config.mjs e2e/topbar-model-switcher.spec.mjs --workers=1`。

### Phase C · 设置页（第二个可见里程碑）

- `frontend/src/react/settings/SettingsPage.tsx`、`SettingsPageChrome.tsx`：桌面两栏 + 页头 56；手机索引/详情 + 底部搜索。
- `SettingsPanes.tsx`、`ModelsSettingsPane.tsx`、`ModelsProviderSection.tsx`、`ProviderList.tsx`、`ProviderRow.tsx`、`ModelsPreferenceSections.tsx`：改用 `GroupCard / GroupRow`；当前模型、服务商、媒体、危险操作四张卡。
- `frontend/src/styles/features/settings-page.css`：删除一次性的卡片/边框/字号规则；保留布局、滚动、手机安全区、动画；手机 24px 卡、64px 行、底部搜索。
- `frontend/e2e/settings-modal.spec.mjs`：更新几何、可访问名与截图；保留保存、草稿、返回焦点、搜索等行为断言。
- 验收：`npm run typecheck`；`npx playwright test --config=playwright.config.mjs e2e/settings-modal.spec.mjs --workers=1`；`frontend/e2e/topbar-model-switcher.spec.mjs` 的管理模型路径复跑一次。

### Phase D · 其余设置分类

- 逐类替换一次性样式；只改呈现，不改 `settings.service` / `settings.store` / 保存语义。
- 验收：设置索引与至少一个复杂分类的截图；`npm run typecheck`；相关守卫。

### Phase E · 推广到首页/侧栏/输入区/目录页（下一轮）

- 按第 5 节执行；每批只跑最相关的一份 spec。

---

## 7. 验收

### 7.1 截图（必须前后对照）

桌面 1440×900、手机 390×844，分别覆盖浅色 / 深色、中文 / 英文：

1. 模型未打开（顶栏 + 输入区入口）
2. 模型面板打开（单模型 / 多模型）
3. 设置索引
4. 设置 · 模型与语音
5. 供应商编辑
6. 设置 · 显示（验证普通偏好行）

Philosophy 主题至少补桌面模型面板和手机设置索引两张。截图存 `frontend/test-results/`，不提交生成物。

### 7.2 交互与无障碍

- 键盘：模型面板方向键 / Enter / Escape / 焦点归还；设置导航方向键；对话框焦点约束；手机返回恢复滚动位置和焦点。
- 状态：hover、pressed、selected、disabled、invalid、focus-visible、reduced-motion、forced-colors。
- 信息：错误靠近字段；保存失败保留输入；未保存草稿在切换服务商/断点变化时不丢。
- 对比度：浅色、深色、Philosophy 四种组合下正文、次级、勾选、危险文字达到 AA。
- 触控：手机行 64px、开关命中区 44px、返回 44px、搜索 52px。

### 7.3 机器检查

- 默认：`npm run typecheck`。
- Phase A：`lint:css-debt`、`lint:surface-ladder`、`lint:button-sizes`、`lint:shadcn`。
- Phase B：`e2e/topbar-model-switcher.spec.mjs` 一份。
- Phase C：`e2e/settings-modal.spec.mjs` 一份；管理模型路径复跑模型 spec。
- 实施后报告 `docs/architecture/debt.md` 的机器计数；`hexColor`、`literalRadius`、`literalFontSize` 保持 0，`idSelector` 不高于 59。

### 7.4 风险

- **主题与守卫**：`themes.css` 是唯一调色板；新增卡背景只能映射现有梯级，不能引入第二套灰阶。改 `--ui-button-radius` 会影响全站按钮，Phase A 后需快速走查主要表面，必要时在 Phase E 逐面收敛。
- **测试契约**：模型/设置 spec 里的几何断言会变；更新时同步改截图与注释，避免“为了过测试而改回旧布局”。
- **信息架构**：把保存改为 dirty 时出现需要跟踪 provider store 的 dirty 状态；若不稳，保留常驻保存条，但只改视觉，不阻塞本批。
- **移动键盘**：底部 sheet、底部搜索、固定保存条三者都要读取 `--keyboard-inset`；实现时先验证草稿、焦点和可视区域，不牺牲输入体验。
- **范围控制**：本批不重写 `settings.service`、不改变保存/清除语义、不修改 Android 与营销站。

---

## 8. 完成定义

- 模型选择器与设置页在桌面/手机上呈现同一套“分组内嵌”语法：大圆角无边框卡、卡内发丝线、行末值 + 箭头、墨色选中态、静默分段。
- 顶栏模型入口、设置索引、设置详情、供应商编辑四处截图能放在一起而看不出“两个产品”。
- 模型切换与答案偏好调整仍 ≤ 2 次操作；设置保存、草稿、返回焦点、搜索、危险操作确认行为不变。
- `npm run typecheck` 通过；两份相关 Playwright spec 通过；CSS 债务计数不上升。
