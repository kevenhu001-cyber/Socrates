# Socrates 前端 UI / 动效 / 功能差距分析（对比 Claude / ChatGPT）

日期：2027-01-01。范围：`frontend-next/`（生产 Web）与相关服务端能力。
本文是当天的观察快照，不是规范；规范仍以 `DESIGN.md` 与 `frontend-next/AGENTS.md` 为准。

## 0. 结论

设计底子已经接近大厂水准：近黑画布、单色 accent、安静阅读列、HeroUI v3 语义组件、
完整的 reduced-motion / forced-colors 处理（`prefers-reduced-motion` 75 处、37 个 keyframe、
3 档 motion token），以及比 ChatGPT 更丰富的学习类内联可视化（ECharts / Plotly / Mermaid /
Three.js / 沙箱 HTML / 白板 / 仿真）。真正的差距集中在三处：

1. **动效是“离散 CSS 过渡”，还不是一套有节奏、有连续性的 motion 语言**。
2. **Canvas / Artifacts 与审批（approval）/ Voice 是功能上的硬缺口**。
3. **大组件单文件过重**（`ChatPage.tsx` 约 112 KB、`Transcript.tsx` 约 123 KB、
   `transport.ts` 约 65 KB），会让后续追平大厂的迭代速度受限。

## 1. 动效对比

| 维度 | 现状（证据） | Claude / ChatGPT | 差距 |
| --- | --- | --- | --- |
| 流式正文 | `streamPaint.ts` 自研逐帧打字机：按积压自适应 80–8000 字符/秒，grapheme 安全，首帧立即显示，完成时整段覆盖 | ChatGPT 按 token 直出，无插值；Claude 也是直接流式 | 自研插值会在高延迟时“追字”，代码/表格只能等 fence 闭合；没有 token 级光标或行内出现节奏 |
| 思考过程 | `turnActivity.module.css`：图标脉冲 + 标题扫光，结束后折叠 | ChatGPT “Thinking…” 闪烁胶囊 + 可展开摘要；Claude “Thought for Xs” 高度过渡 + sparkle | 状态间（思考→回答）没有形变/高度动画，缺少生成计时数字的滚动过渡 |
| 工具步骤 | 折叠行 “N tool steps”，失败行红色 + Retry；运行中脉冲/shimmer | ChatGPT 紧凑 “Searched the web” 胶囊 + favicon 堆叠；Claude “Used tool” chip | 没有 source favicon 拼贴；阶段切换（search→read→done）是替换而不是过渡 |
| 消息操作 | hover 淡入上浮；触屏 44px | ChatGPT 同样 hover 出现，更多常驻按钮 | 基本追平；缺少“复制成功”微反馈的一致性细节 |
| 输入框 | 命名 view transition：展开 300ms / 收起 240ms，填充与控件空间连续 | ChatGPT/Claude 输入框几乎无动画，靠即时反馈 | 已经领先；缺 spring/回弹、拖拽附件重排、发送↔停止的 morph |
| 路由 / 侧栏 | `theme.css` route-stage 220ms view transition；模式切换有 enter/leave | ChatGPT 路由几乎瞬切；Claude 侧栏有轻量过渡 | 没有“会话 → 侧栏标题”的共享元素过渡，没有抽屉手势跟手 |
| 滚动 | `useSendAnchor.ts` 自定义 cubic-bezier 滚动 + 用户意图避让（已是高工艺） | ChatGPT 固定在顶部锚点；Claude 底部跟随 | 可再加滚动位置记忆与“回到底部”悬浮按钮 |
| 动效系统 | 只有 3 档时长 + 少量 easing；37 个 keyframe | 大厂有统一的 spring/持续时间/位移 token 体系 | 缺 `--sc-spring-*`、共享元素与手势动效 token |
| 无障碍 | 75 处 reduced-motion + 7 处 JS `shouldReduceMotion` | 通常只覆盖全局 media query | **已领先** |

## 2. UI 对比

- **视觉**：近黑 + 中性 accent 与 ChatGPT dark 同气质；排版阶梯（16/14/12/24/32）清晰、
  中文字体回退到位，阅读列宽舒服。相对 Claude 的暖色纸感，本产品更接近 ChatGPT。
- **侧栏**：项目 / 最近列表结构清楚，但缺 Pinned、拖拽归组、拖拽排序、折叠成图标轨、
  右键重命名/移动的完整上下文菜单（有部分）。ChatGPT 的目录分组与折叠更成熟。
- **空态**：只有 greeting + composer，干净但偏空；Claude 提供 starter chips
  （Write / Learn / Code…），ChatGPT 也有淡出式建议。可考虑一组克制的学习入口 chip。
- **工具/来源**：正文内 verified citation chip（域名胶囊 + popover 预览 + 跳转）属于
  第一梯队，强于 ChatGPT 的 `[n]` 与 Claude 的角标；但工具折叠行的信息密度偏弱，
  缺少 favicon 堆叠和“已读取 3 页”的可视证据感。
- **图片**：附件卡片、灯箱已有；本次已把图片改为多模态模型原生读图。
- **移动端**：44px 触控、320px 布局测试、抽屉历史区都有；缺手势驱动抽屉。
- **可访问性**：焦点返还、forced-colors、键盘可达性明显强于一般产品。

## 3. 功能对比

| 能力 | Socrates | ChatGPT | Claude | 判断 |
| --- | --- | --- | --- | --- |
| 对话核心（停止/重试/编辑/分支/版本/查找） | 齐全，且有 durable turn 恢复 | 齐全 | 齐全 | 追平，恢复能力更强 |
| 联网 + 引用 | TinyFish + quote 级校验 `cite_sources` + 来源面板 | 搜索 + `[n]` | 搜索 + 角标 | 追平偏上 |
| Canvas / Artifacts | 可视化丰富，但代码执行 markup 预览为静态，rich canvas 编辑不等价 | Canvas 可运行可编辑 | Artifacts 实时编辑 + 版本 | **硬缺口** |
| 代码解释器 | Pyodide 沙箱，输出/CSV | 持久会话 + 文件 IO | 持久会话 | 缺跨轮次状态与工作区 |
| Memory | 有记忆与项目指令，设置内可管 | “Memory updated” 可见提示 | Projects 知识 | 缺对话内透明化提示 |
| Voice | 听写 + 朗读 | 全双工语音模式 | 语音模式 | **缺实时语音** |
| 有风险的代理操作 | 无审批 UI（README 明确未移植） | 确认卡片 / 权限 | 权限与确认 | **硬缺口** |
| 多模态 | 原生图像输入（本次修复）+ 图像生成 | 图/音/视频 | 图/音 | 音视频理解仍缺 |
| 学习能力 | 导师模式、知识图谱、错题本、练习、考试 | 无 | 部分 | **显著优势** |
| 分享 / 协作 | 公开链接 | 链接 + 团队工作区 | Projects 共享 | 缺团队协作 |
| 平台 | Web + Android | Web/iOS/Android/桌面/扩展 | Web/桌面/移动 | 缺桌面端与浏览器扩展 |
| 国际化 | EN / ZH | 多语言 | 多语言 | 基本够用 |

## 4. 衔接（连续性）对比

已有的衔接做得对：发送后 composer 停靠、greeting 切换、模式切换、工具与正文按 block
落位、来源行 40ms 交错进入、输入框展开/收起用命名 view transition。

仍缺的连续性：
- 侧栏选中会话 → 主区域标题 / 内容没有共享元素过渡。
- 会话切换没有交叉淡入 / 预取骨架。
- 抽屉是 HeroUI Drawer 默认过渡，缺手势跟手与回弹。
- 工具状态变化用替换而非 morph；新内容出现时行高变化没有 FLIP/height 过渡。
- Workbench 分栏展开与消息列宽没有联动过渡（有 mode enter/leave，但没有尺寸共享元素）。

## 5. 建议优先级

**P0**
1. 统一 motion 语言：新增 spring / 位移 token，补齐共享元素、抽屉手势、工具状态 morph。
2. Canvas/Artifacts 实时编辑与版本（当前最大功能缺口）。
3. 风险工具审批 UI 契约（服务端先行）。
4. 实时语音输入/输出。
5. 拆分 `ChatPage.tsx` / `Transcript.tsx`，为动效与功能迭代替换成本减负。

**P1**
- 记忆透明化（“已记住…”）、会话侧栏分组/拖拽/折叠轨。
- 命令面板（⌘K）与更完整的全局快捷键。
- 工具来源 favicon 堆叠与证据可视化。
- 空态学习 starter chips。

**P2**
- 跨设备快照历史、桌面端/浏览器扩展、团队协作空间。

## 6. 同日第二轮：提示词清理与优先级实施

### 系统提示词去重 / 去矛盾
- `prompts/response-style.md`：删除与 `visualization.md` 重复的视觉/文本约束；引用禁令压缩为一句。
- `prompts/visualization.md`：删除与 `teacher-mode.md` / `learning-modes.md` 重复的教学 UI 指令与 text-only 重复项。
- `prompts/teacher-mode.md`：删除重复的原生学习节点指令（归口 `learning-modes.md`）。
- `prompts/web-search-routing.md`、`services/webSearch.ts`：删除与 `cite_sources` 工具说明重复的引用流程描述，仅保留反模式提醒。
- `prepare/prompts.ts`：原生工具契约段压缩为工具协议规则，去掉与 Server Policy 重复的段落。

### 已实现
- **动效语言**：`theme.css` 新增 `--sc-spring-soft / --sc-spring-snappy / --sc-spring-pop / --sc-motion-spring`；
  应用到消息操作、表格操作浮层、运行中步骤、输入框动作、选择器翻页、Canvas 分栏过渡。
- **Canvas 实时编辑**：Canvas 面板从 `ChatPage.tsx` 拆分为 `CanvasPanel.tsx`，新增编辑/预览切换，
  预览用 `react-markdown`（GFM + KaTeX）实时渲染当前草稿。
- **拆分 ChatPage**：另拆出 `StarterChips.tsx`、`MemoryContextChip.tsx` 与 `CanvasPanel.tsx`。
- **空态学习 chips**：欢迎语下方三个学习入口（讲清概念 / 出题 / 对比概念），点击只填入输入框。
- **来源 favicon 堆叠**：回复来源入口显示最多三个真实站点 favicon，失败回退地球图标。
- **记忆透明化**：输入框上方显示已启用记忆条数与设置入口。
- **侧栏分组拖拽**：最近会话可拖拽到项目文件夹，放下后以 PATCH 移动并提示错误。

- **拆分 Transcript**：来源相关 UI（favicon 标记、来源列表、来源浏览器、回复来源入口）
  拆到 `Sources.tsx`，Transcript 只保留阅读布局与证据入口的调用。
- **实时语音（语音对话循环）**：新增 `VoiceModeButton.tsx`，复用现有 `voiceEngine.ts`
  （静音检测录音 → `/api/v2/stt` 转写 → 自动发送 → 等待回复 → 云 TTS/系统 TTS 朗读 → 再次聆听），
  在输入框旁提供语音对话开关与实时状态。
- **共享元素过渡（会话标题）**：侧栏会话标题与对话页标题共享 `session-title` 视图过渡名；
  侧栏点击时在旧帧挂上共享名、导航后交接给线程标题，spring 曲线 + 旧新标题交叉淡入；
  会话之间切换由两端标题直接配对；支持 reduced-motion 降级。
- **移除工具审批 UI**：删掉 ChatPage 的 approval 提示条与 `useConversation` 中
  `approvalWaiting` 状态（保留传输层 `tool_approval` 事件映射，等待未来契约）。

### 仍未实施（需服务端契约或跨产品投入）
- **P2**：跨设备快照历史、桌面端/扩展、团队协作空间仍为后续规划。

## 7. 同日已修复项（不属于差距，记录现状）

- **读图**：视觉模型收到的附件图片改为服务端原生 `image_url` 内联（`prepare/nativeImages.ts`），
  不再要求调用 `read_attachment`；客户端上传前对大图做 canvas 压缩（`imageAttachment.ts`），
  保证落盘图片可内联。纯文本模型保持原 pointer 路径。
- **引用**：`citations.ts` 的 `remarkRedundantSourceList` 扩展为支持 Markdown 链接列表、
  编号列表、`### Citations` / `**参考来源：**` 等结尾来源段，全部链接命中已检索页面时移除；
  `prompts/response-style.md` 补充禁止自行追加来源清单的指令。
