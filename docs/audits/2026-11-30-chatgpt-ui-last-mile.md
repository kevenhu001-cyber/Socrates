# 2026-11-30 最后一公里：ChatGPT 对照审计的收尾改动

> dated snapshot：记录 2026-11-30 在 `5dc436ac3`（本地 main）之上的未提交工作区，
> 以及上一轮 `2026-11-29-chatgpt-ui-pixel-parity.md` 之后按「结构 / 品质」分析补完的
> 改动、实测值、验证结果与仍然有意保留的差距。它不描述未来实现。

## 背景

11-30 的 UI 结构分析结论：外壳几何（260 / 52 / 768 / 52）与正文排版已经和 ChatGPT 同档，
但整站的「最后一公里」没有收干净——用户气泡、设置开关、时间戳裁切、页面家族参数、
模型切换器层级、移动端命中区是主要扣分项。P1 清单与 P2 观察写在分析回复里；
本工作区按 P1 全量 + 页面族参数收敛落地，P2 只做与 P1 同源的收尾。

工作区起点本身已带有另一轮未提交的 11-30 改动（主题投影、composer 空草稿主按钮、
资料库空态、工具表面 CSS 清理等）；本文件把它们与本次 P1 收尾一并记录，因为它们是同一个发布单元。

## 改动

### 层级与坏状态（P1）

| 项 | 改动 | 位置 |
|---|---|---|
| 用户气泡 | 深色 `rgb(48 48 48)`、浅色 `rgb(244 244 244)`，`--ui-radius-bubble: 20px`（参考 18；产品保留一档更圆的语言，输入框仍共用） | `themes.css`、`tokens.css` |
| 设置开关 | 恢复 SDK Switch 的 track：`--switch-track-color` 在应用按钮 reset 之后被吃掉，off 态只剩白色 thumb；在设置页按开关状态补回 track，数学开关保持自己的绿色态 | `polish/settings-page.css` |
| 时间戳裁切 | 顶部遮罩前 50% 完全透明，再进入 ramp；被裁掉的「今天 11:44」直接消失，不再留半条灰影 | `parity/transcript.css` |
| 模型切换器 | 桌面 18px/600（参考值），手机保持 14px 紧凑档，避免和工具菜单、composer 争宽 | `packages/ui/src/shell/TopBar.tsx` |
| 空草稿主按钮 | 无字时用中性 fill + 可读的 tertiary 箭头，而不是 45% 不透明度的蓝色圆盘（看起来像「可点但点不动」）；有字仍亮蓝，听写入口留在麦克风 | `packages/ui/src/composer/ComposerControls.tsx`、`parity/composer-unified.css` |
| 移动端命中区 | 消息工具栏 44×44（7 个动作在 360px 内不重叠，gap 2）；模式 tab 保持 36px 视觉，用透明 `::before` 扩到 44 高；composer 的 36px 按钮已有 44 的 `::before` 包装 | `components/chat.css`、`polish/mobile-shell.css` |
| 桌面右键菜单 | 历史行的 `DeferredMenu` 只挂在 history toolbar 里，而桌面为了不重复又关掉了 history toolbar，导致右键 `setOpen(true)` 没有菜单可开；改为在启用右键的地方始终挂载（桌面上就是 0×0 的隐藏 trigger） | `react/message-list/MessageItem.tsx` |

### 页面家族（P1-5）

| 项 | 改动 |
|---|---|
| 资料库标题 | 删除 450 的局部 override，回到 Page Kit 的 600 |
| 资料库搜索 | 高度对齐 `--ui-control-search`（42），不再用桌面 40 |
| 资料库宽度 | 保留 752 窄列（手机结构的桌面延伸），只收敛字重 / 搜索 / 行语法 |
| 项目页搜索 | 桌面封顶 480px，避免在 1040 页面里吸走整行；筛选仍在最右 |
| 项目空态 | 只有空态居中；有内容时列表紧贴工具栏 |
| 资料库空态 | 插画纸改成「文档图标 + 两行占位线」，卡内保留真正的上传按钮；不造假模板卡 |
| 资料库页签 | 手机横向滚动条带加右缘 mask 作为「还有更多」提示，末尾内边距保证最后一个 chip 不被吃掉 |

### 主题与表面

| 项 | 改动 |
|---|---|
| philosophy 主题 | `--ui-bg-ask` 投影到暖色 composer / 加号菜单；侧栏卡片画 `--ui-bg-page` 而不是固定的 `--ui-canvas`，避免暖纸页外出现白边；hero 标题使用 `--font-display`（Newsreader），主题不再只是换色 |
| 行内代码 | 1px/4px 内边距、去掉描边，字号 0.9em；不再像一个独立小盒子把标点挤开 |
| 工具表面清理 | 删除已无生产者的 `.tool-activity-burst-*`、`.tool-burst-*`、`.agent-activity-preview`、`.rn-tool-actions`、`.rn-thinking-step` 尺寸规则，以及设置页已搬进 Page Kit 的 `.settings-info-*` / `.settings-card--toggle` 规则 |

### 测试

- `chat-workbench`：用户气泡断言改为 20px / `rgb(48, 48, 48)`。
- `shadcn-theme`：新增主题接线断言——`.main-bg` 必须等于 body 的页面色；philosophy 下 composer 必须等于 `--ui-bg-composer`，hero 字族必须包含 `Newsreader`；移动端开关 track 不能是透明。
- `message-toolbar-touch`：图标选择器从 `button > svg` 改为 `button svg`（SDK Button 的 `ButtonInner` span 包了一层），命中盒取 `closest('button')`，手机断言 44、桌面断言 32。

## 验证

在 `frontend/` 下按最终 diff 做一次合并验证：

- `npx tsc --noEmit`：通过。
- `npm run lint:css-debt` / `lint:button-sizes` / `lint:font-weight` / `lint:surface-css` / `lint:surface-ladder` / `lint:shadcn` / `check-packages-dom.mjs`：全部通过，未放宽任何守卫或基线。
- Prettier：所有改动文件通过。
- `npm run build`：通过。
- Playwright（单 worker）：`chat-workbench`、`shadcn-theme`、`message-toolbar-touch`、`mobile-ui-alignment`、`target-size`、`message-list-compat`、`turn-activity`，以及 `library-directory --grep "directory headings and actions align"`、`topbar-model-switcher --grep "header is a 52px bar"`：全部通过。
- 完成态：`test/finishViewport.test.mjs` 5/5；`stream-finish-stability` 4/4；`visual-system-convergence --grep "prose identity and geometry survive"` 2/2。

## 完成态滚动锚点（跟进失败）

`stream-finish-stability`（desktop/mobile）和 `visual-system-convergence` 的 prose 几何断言在干净
HEAD `5dc436ac3` 上失败，本轮一并修复。根因是三处叠加：

1. 捕获的 inner anchor 可能是 `.turn-evidence` 之类的旁支块（`querySelectorAll` 按文档顺序返回，
   不受选择器列表顺序影响），不是答案正文；
2. 当 inner anchor 失效回退到整行时，用的是 inner 节点的 offset 去对比整行的 top，offset 语义不一致；
3. 思考条在 finish 之后才从 44px 折叠到 0。手机在 `scrollTop: 0` 时没有向上滚动空间，滚动补偿是
   负数、被 clamp 到 0；而整行有 live-turn 的 `minHeight`，思考条移除时行盒高度不变，`ResizeObserver`
   不会触发，所以连一次修正都没有。

修复（`frontend/src/chat/turn/finishViewport.ts`）：

- 捕获时显式优先 `.tool-run-prose` 的第一个可见块，跳过零高度占位，不再把 `.rn-turn-activity` 当锚点；
- 记录整行自己的 `anchorRowOffset`，回退路径不再拿 row 对比 inner offset；
- 新增 `reserveStreamRowTop`：需要向上补偿但已经到顶时，用持久化的 `_turnAnchorMarginTop` 把答案行
  下移缺失的量（和 retry 锚点同一机制），正文保持原位；
- 同时观察答案行（而不只是正文节点）的 ResizeObserver，并新增 `MutationObserver`——React 移除思考条
  是 childList 变更，MutationObserver 在 paint 前触发，因此 44px 不会先画出来、下一帧才修正；
- 观察窗口从 500ms 放宽到 4s，覆盖延迟退休的 turn chrome。

代价是答案上方保留一条 44px 的留白（原思考条的位置）。这个 margin 与 retry 锚点共用
`_turnAnchorMarginTop`，由 `anchor/hold.ts` 的 `retireSpentReserve` 在下一轮开始或离屏后释放，
不会永久堆高转录区。

`visual-system-convergence` 的几何断言改为比较 prose 组合本身（首个正文块到最后一块的跨度与块间距），
而不是把 live 状态条也算进去的 `.msg-body` 高度——后者在 finish 时本来就会变。

结果是 `stream-finish-stability` 四个用例全部通过：手机帧差归零（`contentOffset` 196 → 196），
`_turnAnchorMarginTop = 44`，`scrollTop` 保持 0；桌面同样稳定。

## 仍然有意保留的差距

- 辅导模式没有独立首页（学习计划 / 继续上次 / 推荐主题）；顶栏模式开关的视觉权重仍高于实际差异。
- 侧栏 footer 的三个图标（主题 / 显示 / 设置）与抽屉里隐藏它们的不一致，仍是 P2。
- 移动端 composer 的「中」胶囊只写一个字，含义依赖 tooltip；本轮没有更名。
- 插件页英文描述来自 mock 数据；线上 API 是否返回本地化文案不在 UI 层能定。
- 资料库保留 752 窄列与自己的空态语法：这是有意的产品形态，不是遗漏。
- 用户气泡用 20px 而非参考的 18px：保留与 composer 同一档圆角语言。
