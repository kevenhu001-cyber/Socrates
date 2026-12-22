# 2026-12-22 UI gap audit — Socrates vs. Claude mobile reference

> 这是一份带日期的证据快照，不是第二份设计合同。现行跨端原则见 [`README.md`](README.md)；Web 实施合同见根级 `DESIGN.md`。

## 方法

- 阅读 `PRODUCT.md`、根级 `DESIGN.md`、`frontend-next/design/COMPONENTS.md`、`frontend-next/design-qa.md`、Web theme/CSS、Android Compose token/页面实现、Android 历史 parity 文档和 ADR。
- 用 production build + preview 的实际页面截图检查 Web desktop/mobile 的首屏、聊天、Library、Learning、Settings；截图只作证据，不提交仓库。
- 对用户提供的 5 张 Claude Android 深色截图做视觉拆解和近似采样；这些数值不是官方规范。
- Android 结论主要来自源码审查；本次没有运行 Android emulator 做端到端截图，因此 Android 运行时视觉结论需要在 Phase 1 前补验。

## 当前已经很强的部分

1. **产品身份方向正确。** 根级 `DESIGN.md` 已把 Socrates 定义为学习工作区，而不是第三方聊天产品的复制品；“conversation first / learning is the difference / restrained material”与 Claude 参考所体现的方向一致。
2. **Web token 基础成熟。** `frontend-next/app/theme.css` 已经有 type scale、间距、radius、motion、surface、focus、z-layer 等系统变量；`app/lib/theme.ts` 也将 Mantine 组件接到共享角色上。
3. **Web desktop 聊天首屏干净。** 侧栏安静，中央邀请语和 composer 是主角，发送按钮单色，整体已经明显接近“内容优先”的方向。
4. **Web mobile 设置页结构较好。** 大标题、圆角分组、行内图标、右侧弱提示和分组留白已经接近 Claude 设置截图中的有效模式。
5. **Android composer 静止态先进。** `SocratesApp.kt` 中 compact conversation 已是单行胶囊，展开/录音/附件时再变高；这正是 Web mobile 还缺少的语义。
6. **Android 设置分组基础好。** `NativeSettings.kt` 已经使用圆角分组、细分隔线和一致的行高，说明原生端并不缺实现能力，缺的是统一治理。
7. **设计债 reset 已经完成关键纠偏。** 2026-12-22 的 reset 移除了强制深色、第三方像素法律、假语音入口和过时守卫，为本轮建立自有系统扫清了矛盾。

## 核心差距

### G1. 设计权威分裂，且有一份“伪共享源”

事实：

- Web 生产端使用 `frontend-next/app/theme.css` 的 `--sc-*` 变量。
- Android 使用 `SocratesDesign` / `SocratesTheme.kt`。
- `packages/theme` 注释曾称跨端/单一来源；本 PR 已修正这些过期注释，但 `frontend-next/package.json` 仍不消费它，仓库中也没有活跃的生成 CSS 管线。
- `packages/ui` 似乎没有生产 shell consumer，reset 文档也已标注这是架构决策，不应静默删除。

影响：新功能会继续复制局部视觉值，设计评审没有稳定对象。

方向：先统一语义和治理；之后明确选择“退役/合并 packages/theme”或“让它真正生成 Web CSS 与 Kotlin”。不要新建第四份 token 真源。

### G2. Android 深色页面仍是纯黑

事实：`SocratesControls.kt` 中 `ChatPage` / `Page` 为 `Color.Black`；Web 深色 canvas 已转为柔和石墨 `#171716`，根级 `DESIGN.md` 明确不用纯黑。

影响：跨端材质的第一印象不同；Android OLED 黑虽然省电，但会让浮层、正文和系统边缘显得硬，和 Claude 参考中“相邻灰阶分层”的安静感相反。

方向：Phase 1 把 Android 页面/聊天画布纳入同一深色阶梯。这里应复制**语义**，不要求色值逐位相同。

### G3. Web mobile composer 静止态过重

事实：

- `chat.module.css` 的小屏 composer 默认是输入行 + 控制行的两行结构，最小高度约 96px。
- 只有容器宽度达到约 32rem 后才切换为更紧凑的单行布局。
- Android 在相同语义下使用约 56dp 的 compact capsule。

影响：手机首屏的可读内容被输入区压缩；即使界面没有很多颜色，也会显得杂乱，因为持久 chrome 占比过高。

方向：Web mobile 静止态改为一行紧凑胶囊；输入增长、附件、录音或用户打开高级控制时再展开。模型/推理等控件应遵循“默认隐藏、非默认可见、可随时恢复默认”。

### G4. Library mobile 首屏违反渐进披露

事实：移动端 Library 首屏同时出现标题、描述、搜索、筛选/排序、视图切换、模板推广和内容卡。Claude Artifacts 参考的第一主角是内容预览，而不是所有管理工具。

影响：用户自己的内容被挤到第二视觉层；模板和操作控件比学习成果更显眼。

方向：内容优先；搜索保留一个明确入口；筛选/排序/视图合并或按需出现；模板推广移到空态、新建上下文或低库存状态。

### G5. 蓝色语义不稳定

事实：Web action/focus 蓝色与 Android Accent/Link 蓝色不同；Web 当前已将蓝色限制为链接、焦点、选中、信息和真实语音动作，但 Android 与学习界面仍有更醒目的蓝色进度/选中表达。

影响：用户无法稳定理解“蓝色意味着什么”；蓝色有时像品牌装饰，有时像状态，有时像交互 affordance。

方向：建立跨端 `action` / `focus` / `link` / `selection` / `progress` 角色表。允许数值因平台微调，但语义必须一致。

### G6. 图标与工具菜单存在彩色噪音

事实：Web 工具菜单中部分 glyph 使用分类彩色；Claude 截图的系统 chrome 几乎完全单色，彩色主要留给内容本身。

影响：菜单本身成为视觉焦点，削弱“工具在手边，不在眼前”的原则。

方向：系统 chrome 单色化。若学习分类确实需要颜色辅助扫描，应限制在数据/状态角色，而不是给普通工具入口上装饰色。

### G7. 历史 parity 语言仍有牵引力

事实：`apps/socrates-android/PARITY.md` 和若干注释保留 ChatGPT 对齐表述；虽然 `mobile-reference.md` 已标为历史证据，但“历史证据”和“当前合同”的边界需要反复显式化。

影响：后续修改容易再次把截图测量当作需求。

方向：保留历史材料，但所有新评审只引用 `docs/design/README.md` 与平台实施合同。不要在测试或代码注释中写第三方精确像素。

### G8. CSS 结构债务放大视觉漂移风险

事实：`chat.module.css` 超过 7k 行，并保留 override-era 的重复 composer/header 块；reset 文档已明确这不应在视觉 sweep 中一次性重写。

影响：即使是正确的 token 和设计原则，也可能被层叠顺序与重复块抵消，审查成本高。

方向：按 owner 逐步拆分；每次视觉改动只整理自己触达的块，并保留行为回归测试。

## Claude 参考与 Socrates 现状对照

| 维度 | Claude 参考观察 | Socrates 当前状态 | 判断 |
| --- | --- | --- | --- |
| 深色层级 | 约 3–4 个相邻灰阶，几乎不用纯黑做应用画布 | Web 已是石墨阶梯；Android 页面仍纯黑 | Android 是最明确差距 |
| 用户气泡 | 低饱和蓝灰 | Socrates 明确中性气泡 | 不跟 Claude；这是产品差异 |
| 设置 | 大标题 + 圆角分组 + 细分隔线 | Web/Android 都已有相近基础 | 保留并统一语义，不需重做 |
| Artifacts/Library | 内容预览优先，工具少 | Library mobile 工具与模板过多 | 优先级最高的信息架构问题 |
| Composer | 静止紧凑、底部动作少 | Android 接近；Web mobile 偏重 | 跨端语义需要统一 |
| 工具过程 | 单行/折叠，必要时展开 | Web 已有类似能力但视觉与文案需继续克制 | 方向正确，继续降噪 |
| 图标颜色 | chrome 单色，内容可彩色 | Web 工具菜单有彩色 glyph | 应减少装饰性彩色 |
| 排版 | 大标题、正文、公式层级清晰 | Web 学习/聊天基础较好，Library/Learning 密度不均 | 学习内容排版是优势，不是后补 |

## 建议验收顺序

1. **先验 Android dark canvas**：真机或 emulator 截图对比纯黑与石墨阶梯，不要只改色值。
2. **再做 Web mobile composer**：必须覆盖键盘弹出、草稿保留、附件、录音、focus return、safe area、多行输入。
3. **再重排 Library mobile**：首屏截图应能一眼看到用户内容；工具区不超过两行。
4. **最后做 token/component 架构**：不要在视觉问题尚未统一时先做大迁移，否则会把混乱固化进新系统。

## 不本次处理的事项

- 不实现视觉改动；本 PR 只建立规范、证据与路线。
- 不删除 `packages/ui` 或 `packages/theme`；这是独立架构决策。
- 不复制 Claude 用户气泡、底部 Tab 或品牌图标。
- 不把截图采样值写入自动化测试。
