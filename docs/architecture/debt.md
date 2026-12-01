# 双栈债务台账

> 这是**唯一**的债务台账。任何"清理完成 / 收敛完成 / 债务清零"的汇报，都必须引用这里的数字和复核命令；没有数字的"完成"不算结论。
>
> 数字以脚本输出为准。下表是 2026-12-01 的快照，刷新方式见每一节。

## 为什么需要这个文件

在 2026-12-01 之前，这个仓库同时存在两套互不覆盖的判据：

- **守卫基线**：`check-button-primitive`、`check-shadcn-adoption`、`check-state-ownership`、`check-react-globals`、`check-z-index`、`check-font-weight`、`check-orphans` 全部为 0，支持"已经清理完了"。
- **结构扫描**：`src/legacy/` 仍有 83 个模块、被 193 个第一方文件 import 341 次，`src/legacy/` 之外还有 182 处 `getElementById` 调用和 38 处 HTML 写入，支持"还剩很多"。

两份报告都不算错，因为它们回答的不是同一个问题。结果就是每轮 AI 都能选到支持自己结论的那个指标，用户拿到的"完成"无法复核。这个文件把双栈本身变成一个**可执行、只能下降**的数字。

## 一、双栈（机器守卫：`check-dual-stack`）

```bash
node frontend/scripts/check-dual-stack.mjs            # 门禁，超基线即失败
node frontend/scripts/check-dual-stack.mjs --report   # 刷新本表
node frontend/scripts/check-dual-stack.mjs --update   # 收紧基线（只能降）
```

| 指标 | 当前 | 基线 | 归零还差 |
|---|---:|---:|---:|
| `src/legacy/` 下的模块数 | 83 | 83 | 83 |
| import `src/legacy/` 的第一方文件数 | 193 | 193 | 193 |
| 指向 `src/legacy/` 的 import 边数 | 341 | 341 | 341 |
| `src/legacy/` 之外的 `getElementById` 调用 | 182 | 182 | 182 |
| `src/legacy/` 之外的 `innerHTML` / `insertAdjacentHTML` 写入 | 38 | 38 | 38 |

口径：DOM 指标由 TypeScript AST 统计**调用/赋值节点**，注释和字符串里的同名文本不计。旧文档里"282 处 / 97 文件"是 `rg` 的原始文本抽样，包含注释与宿主查找，和这里的 192 不是同一个数，不要混用。

DOM 写入最集中的文件（`--report` 输出，随代码变化）：

| 文件 | 写入数 |
|---|---:|
| `src/react/pages/workspace/workspace.dialogs.tsx` | 11 |
| `src/chat/templateSlash.ts` | 10 |
| `src/react/lib/boot/specs.tsx` | 9 |
| `src/render/visualization.ts` | 9 |
| `src/render/viz.ts` | 9 |
| `src/render/vizMermaidQueue.ts` | 8 |

### 已完成的收口

| 日期 | 范围 | 指标变化 |
|---|---|---|
| 2026-12-01 | 附件接线改由 composer 宿主显式绑定 / 释放，删除 `socrates:composerready` 事件与 `DOMContentLoaded` 自动接线 | `domLookups` 192 → 182 |

## 二、CSS 债务（机器守卫，未归零）

```bash
npm --prefix frontend run lint:css-debt
cat frontend/scripts/css-debt.baseline.json
```

| 指标 | 当前上限 | 说明 |
|---|---:|---|
| `!important` | 22 | 需要清除的强制覆盖 |
| 字面 hex 色 | 31 | 应走 `--ui-*` 语义色 |
| 字面 `border-radius` | 0 | 已归零 |
| 叠加 ID 选择器 | 2 | 应改为 class |
| ID 选择器总数 | 74 | 桌面表面收口的主要残余 |
| `@keyframes` 块 | 45 | 未使用的会直接失败 |
| 字面 `font-size` | 9 | 应走字阶 token |

`css-debt.baseline.json` 是权威来源；本表只是它的可读摘要。

## 三、已归零的守卫

这些不是"待办"，是**回归防线**——保持 0，新增即失败：

| 守卫 | 冻结的内容 |
|---|---|
| `check-button-primitive` | `src/react/**` 里裸 JSX `<button>` |
| `check-shadcn-adoption` | 未适配的控件、兼容控件、遗留 DOM/template 控件 |
| `check-state-ownership` | 字符串键 `stateStore.dispatch` 写入 |
| `check-react-globals` | React 直读 app 私有 `window.*` |
| `check-react-roots` | `ownedRoot.ts` 之外的 root 创建 |
| `check-z-index` | 字面 `z-index ≥ 10` |
| `check-font-weight` | 字面字重 |
| `check-orphans` | 无 inbound import 的模块 |
| `check-chat-layering` | `src/chat/**` 反向依赖 `src/react/**` |
| `check-forwarding-shims` | 只做 re-export 的转发文件 |
| `check-explicit-any` | 生产代码里的 `any` |
| `check-empty-catch` | 未埋点的空 catch |

## 四、什么才算"清理完成"

必须同时满足四条：

1. 第一节的五个指标**全部为 0**；
2. 第二节各项归零，或在文件里逐条写明"有意保留"及理由；
3. 第三节的守卫保持 0；
4. `frontend/src/legacy/` 目录被删除。

只满足第 1 条时，正确说法是"**双栈已冻结，还剩 83 个模块 / 192 处 DOM 查找 / 38 处 HTML 写入**"，不能说"清理完了"。

## 五、收敛顺序

1. **冻结（已生效）**：新代码不得 import `src/legacy/`，不得新增 `getElementById` / `innerHTML` 写入；守卫会失败。
2. **附件**：`src/attachments/render.ts` 的 `socrates:composerready` / `DOMContentLoaded` 接线改由 composer 宿主显式绑定和释放；覆盖宿主重挂载、粘贴、拖放、文件选择。
3. **消息三态**：按 live / 未挂载 / 分享三态排查写入者，保留旧消息的 HTML 读取。
4. **分享只读**：接管顺序固定为「标记只读 → 释放聊天 root → 释放工具 turn 与可视化资源 → 清空并渲染」。
5. **删除 `src/legacy/`**：当 `legacyImporters = 0` 时目录才可删。

每完成一项：跑 `--update` 收紧基线 → 用 `--report` 刷新本表 → 在提交信息里写上指标的增减。
