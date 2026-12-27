# ADR 0033 — Web 视觉体系回归 HeroUI 原生设计并采用中性 ChatGPT 式工作台

- 状态：Accepted
- 日期：2026-12-27
- 决策者：项目所有者
- 关联：0030、0032（由本 ADR 取代）、[`../../DESIGN.md`](../../DESIGN.md)、[`../../frontend-next/design/COMPONENTS.md`](../../frontend-next/design/COMPONENTS.md)

## 背景

2026-12-27 所有者要求对生产 Web 前端做一次全面视觉重构：不新建并行前端或设计体系，直接清理现有实现；删除历史 CSS、重复定义、过度封装与相互矛盾的旧设计约束；最大程度回归 HeroUI v3 官方组件、默认样式和设计令牌，只在有明确产品需求时自定义；整体目标是现代、极简、干净、精致，并在 HeroUI 允许的定制范围内逼近 ChatGPT 的安静工作台式界面。

ADR 0032 记录的方向包含 navy 用户气泡、彩色 launcher 图标、移动 More 启动格，以及对若干自定义几何和材质的手工钉定。这些规则在当前目标下继续生效会产生两类问题：

1. 它们把产品视觉所有权继续留在 Socrates 手工体系里，与“信任 HeroUI 官方设计决策”的新要求冲突。
2. 彩色启动格、navy 气泡和装饰性模板/卡片让界面偏离 ChatGPT 式的中性、低噪声工作台，且需要更多例外文档和覆盖样式维护。

0032 中仍然成立的事实与产品需求是真黑深色第一印象、移动端 composer 控制可发现、学习内容可视化需要自己的数据色，以及蓝色不应扩散成装饰性 chrome。

## 备选方案

### A. 保留 0032，仅在 Web 端增加例外

继续承认 navy 气泡、彩色 launcher 和手工材质，再在 Web 端写明“尽量 HeroUI”。这会让同一语义在两套权威之间来回仲裁，正是本次要消除的历史干扰。

### B. Web 全面回归 HeroUI，保留窄的产品定制（采用）

HeroUI v3 是 Web 视觉系统和组件状态的唯一上游。Socrates 只保留明确产品需求的定制：真黑/浅纸中性表面阶、CJK 字体回退、阅读宽度、触摸命中、学习内容/图表/文档颜色、助手对话和 composer 的工作流布局。导航、列表选择、设置行、目录行、按钮、菜单、弹层和表单优先使用 HeroUI 原生语义。

### C. 完全禁止自定义

机械使用 HeroUI 默认主题会放弃所有者要求的黑色第一印象、CJK  typography、阅读宽度和学习内容可视化需求；这不符合产品目标。

## 决策

选择 **B**，并取代 ADR 0032。新约束如下：

1. **HeroUI 是 Web 视觉权威。** 控件、浮层、表单、菜单、焦点、悬停、按下、禁用、圆角、阴影和状态色默认属于 HeroUI。重写一个 HeroUI 已经拥有的状态必须有明确、狭窄的产品理由。
2. **中性工作台。** 深色画布保持真黑；侧栏、字段、浮层以少量中性灰阶分离。用户消息气泡使用中性 default surface，不再是 navy 品牌例外。助手正文直接落在画布上。
3. **蓝色收敛。** HeroUI accent 只承担主动作、链接、焦点和必要的信息语义；被动上下文、普通选中、装饰性 pill、导航和列表选择不使用蓝色。
4. **图标与目录统一单色。** More、Projects、Library、Plugins、Learning、Exams 和 Scheduled 等入口使用同一套单线图标与安静行式目录，不再保留彩色 launcher/启动格作为单独视觉语言。
5. **Composer 是一个安静字段。** 输入、附件、模型、听写和发送共享一个清晰所有者；被动模型/项目/连接上下文为中性。移动端两行 composer 作为工作流布局保留，但它不是一套独立视觉材质。
6. **内容色不是 chrome。** 图表、学习状态、文件类型、语法高亮、文档和媒体可以使用自己的语义色；这些颜色不得外溢成导航、按钮或普通卡片装饰。
7. **旧宪章降为历史证据。** `docs/design/README.md`、Claude/ChatGPT 参考拆解和 2026-12-22/25 的审计只保留其观察价值；当前 Web 合同以根 `DESIGN.md`、`frontend-next/AGENTS.md` 和组件注册表为准。

## 影响

- 代码：`frontend-next/app` 的全局样式、chat、workspace shell、settings、More/Projects/Plugins/Library/Learning/Exam/Tasks、共享 `app/ui` 包装层会原地收敛；不创建新前端工程。
- 数据：无 schema 或 wire 兼容影响。
- 部署：纯前端视觉与样式重构，沿用现有构建/回滚路径。
- 文档：0032 标记为被 0033 取代；`DESIGN.md`、组件注册表、`docs/design/README.md` 和债务台账需要同步。

## 可逆性

- 回滚成本：中。样式与组件修改可 git revert，但多个表面的清理会交织在同一 refactor 中。
- 回滚步骤：按最终 refactor 提交 revert；文档单独还原 0032/0033 状态与 `DESIGN.md`。

## 相关链接

- [ADR 0030](0030-cross-product-ui-system.md)
- [ADR 0032](0032-ui-charter-revision-owner-direction.md)
- [`../../DESIGN.md`](../../DESIGN.md)
- [`../../frontend-next/design/COMPONENTS.md`](../../frontend-next/design/COMPONENTS.md)
