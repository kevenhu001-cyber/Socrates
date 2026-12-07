# 2026-12-07 ChatGPT UI 打磨：本轮实际落地与证据

> 基线：`819cde8`（"Polish button and control capsule radii"），分支 `arena/482489db-socrates`。
> 本文只记录**本轮改了什么、用什么证据确定、验证到什么程度**；不重复 `DESIGN.md` 的 Token 表。
> 前一轮的「偏差清单」在实测后被推翻了大半，第 1 节保留这份修正，因为下一次最容易重犯的就是它。

## 1. 先纠正上一轮的误判

上一轮我基于 `docs/design/assets/chatgpt-alignment/` 里 11 月的对照截图取色，得出「深色画布 `#000`、侧栏 `#1a1a1a`、输入框 `#303030`，都与 ChatGPT 有差距」的结论。**这是错的。**

用仓库当前的 Linux 视觉基线（`frontend/e2e/design-system-visual.spec.mjs-snapshots/*-chromium-linux.png`）重新取色：

| 表面 | 实测 | ChatGPT | 结论 |
| --- | --- | --- | --- |
| 深色 侧栏 | `#171717` | `#171717` | 已对齐 |
| 深色 画布 | `#0d0d0d` | `#0d0d0d` | 已对齐 |
| 深色 输入框 | `#212121` | `#212121` | 已对齐 |
| 浅色 侧栏 / 画布 / 输入框 | `#f9f9f9` / `#ffffff` / `#f4f4f4` | 同 | 已对齐 |

再用 `css-war-audit.mjs` 逐条确认几何的**胜出规则**：

| 角色 | desktop | mobile | 规范 | 结论 |
| --- | --- | --- | --- | --- |
| 侧栏导航行 高 | `--ui-control-desktop` = 36 | `--ui-control-touch` = 44 | 36 / 44 | 已对齐 |
| 侧栏导航行 圆角 | `--ui-radius-sidebar-row` = 10 | 同 | 10 | 已对齐 |
| 历史行 高 | `--sidebar-row` = 36 | `--ui-control-touch` = 44 | 36 / 44 | 已对齐 |
| 历史行 字号 | `--ui-text-ui` = 14 | `--ui-font-size-md` = 16 | 14 / 16 | 已对齐 |
| 分组标签 字号 | `--ui-font-size-xxs` = 12 | `--ui-font-size-sm` = 14 | 12 / 14 | 已对齐 |
| 顶栏 高 | `--ui-desktop-header` = 52 | mobile header + safe-area | 52 | 已对齐 |
| 用户气泡 圆角 | `--ui-radius-bubble` = 24 | — | 24 | 已对齐 |
| 对话正文 | `--prose-size` = 16 | — | 16 | 已对齐 |
| 问候语 | `--ui-text-hero` | 同 | 24 | 已对齐 |

**所以本轮没有改配色，也没有改任何尺寸 Token。** 结论是：这套系统真正健康的部分就是配色与几何；本轮修的是四个具体缺陷，外加一个**既有失败**。

> 教训已写进 `DESIGN.md` §5.1：`--match` 是子串匹配（必须配 `--sel` 精确锚定）；像素取色能看表面与 1px 描边，但**不能用来判断字号**（CJK 与抗锯齿有 ±2px 误差）；取色前先确认那张图是不是当前基线。

## 2. 本轮改动

| # | 缺陷 | 证据 | 改动 |
| --- | --- | --- | --- |
| 1 | 桌面顶栏模型触发器有 1px 内描边，ChatGPT 是裸文字 | 基线像素扫描：`#1b1b1b` @ x=260 / x=406（`#0d0d0d` 底上） | `parity/topbar.css`：去掉 `--topbar-model-keyline` 的静止描边，只保留 `:focus-visible` 的焦点环 |
| 2 | 中文问候池 8 条里 5 条是同一句「随时可以开始。」，`renderGreeting()` 去重后只剩 4 条，随机化等于没有 | `src/i18n/zh.ts` 原文 | 8 条各不相同，保持一句、无称呼、无时间 |
| 3 | 手机问候被钉在固定文案，桌面才轮换 | `HomeStartComponents.tsx` 的手机分支读 `home.mobilePrompt` | 两个视口都渲染同一个轮换问候；视口只改字号（`--ui-mobile-font-greeting`）。删掉已无消费者的 `home.mobilePrompt` |
| 4 | **既有失败**：`themePalette.test` 的 `dark.text.secondary` 期望 `#cdcdcd`，实际 `#afafaf` | `packages/theme/src/tokens.ts` 的 HSL 来源是 `0 0% 68.63%`，而 `rn.ts`、`themes.css`、`DESIGN.md` 三处都是 `#cdcdcd` | HSL 来源改为 `0 0% 80.39%`（`#cdcdcd`），三处投影一致 |

第 4 项不是本轮引入的：在干净 HEAD 上 `test/themePalette.test.mjs` 就有 1 项失败（已用 `git stash` 双向验证）。它属于「唯一来源落后于投影」，正是 `check-surface-ladder` / `themePalette` 这组守卫存在的理由。

## 3. 新增守卫

`frontend/test/greetingPool.test.mjs`（12 项）：对 `en` / `zh` × `chat` / `tutor` 断言

- 池内**没有重复行**（否则 `renderGreeting()` 会静默把池缩水）；
- 至少 4 条不同文案；
- 每句 ≤ 40 字符、首尾无空格。

**已验证它抓得住原始缺陷**：把 `zh.ts` 还原成旧文案后，2 项立刻变红（`zh chat greeting pool has no duplicate lines`、`… at least four distinct lines`），恢复后 12/12 通过。

这类"数据重复让随机化失效"的问题，`check-i18n-locales`（键集一致）和 `check-i18n-callsites`（键存在）都覆盖不到——它们只关心键，不关心**值**。

## 4. 顺手修的工具

`frontend/scripts/css-war-audit.mjs` 在 `foundations/ui.css` 里遇到 `@import 'tailwindcss/theme.css'` 这类**包内裸说明符**时会 `ENOENT` 直接崩，一条胜出规则都打不出来——而这正是改样式前唯一该看的表。现在裸说明符与不存在的目标会被跳过（保留原顺序位置），相对路径照常递归。

## 5. 验证

| 项 | 结果 |
| --- | --- |
| `npm run lint`（含 tsc 与 31 个守卫） | 通过 |
| `npm run build` | 通过 |
| `npm run test:unit` | 1591 项，**0 失败**（11 skipped） |
| `node scripts/check-doc-paths.mjs` | 通过 |
| `npx prettier --check`（改动文件） | 通过 |

**沙箱限制，需要 CI 复核：**

1. 本沙箱只放行 `github.com` / `codeload.github.com` / `api.github.com` / `registry.npmjs.org` / `pypi.org` / `files.pythonhosted.org`，**Playwright 浏览器与 Electron 二进制都下载不下来**，因此 Playwright e2e 与视觉基线**没有在本轮运行**。需要 CI 跑 `test:e2e:required` 与 `test:e2e:visual`。
2. `frontend/wasm/` 是 gitignored 的构建产物，沙箱无 Rust 工具链。为让 `tsc` / `vite build` / `npm run test:unit` 能跑，我在本地写了替身（`wasm/socrates_wasm.js` + `.d.ts`），**不提交**。CI 用 `npm run build:wasm` 产出真件。
3. 视觉基线需要重渲：第 1 项去掉了顶栏描边，`home-*` / `chat-*` / `settings-*` 的基线会因此变化。CI 的 `visual` 项目是建议性的（`continue-on-error`），不会因此变红，但**应有意图地**更新：`npm run test:visual:update`（或 `test:visual:update:docker` 保证与 CI 逐像素一致）。

## 6. 本轮**没有**动、需要产品拍板的项

这些项我判断不该由实现单方面决定，因此保留现状：

1. **桌面顶栏同时显示模型名与思考强度**（`Beagle 中 ⌄`，`TopBar.tsx:174`）。ChatGPT 顶栏只有 `ChatGPT ▾`；Socrates 在同一个控件里塞了两个层级。删掉 `· 中` 会丢失"当前思考强度"这一可见信息——需要确认是否允许。
2. **桌面没有会话标题**（`topConversationTitle` 只在 `phone` 分支渲染，且 `topbar.css` 无对应桌面样式）。ChatGPT 桌面会话页顶栏显示标题。
3. **用户气泡圆角 24 vs 18**。`docs/ref/chatgpt-parity.md` 记录参考值 18，`DESIGN.md` 记录 24（"推导"），`docs/audits/2026-11-30` 说"参考 18；产品保留一档更圆的语言"。三处互相矛盾，需要一个裁决。
4. **手机历史行字号 16px**（`--ui-font-size-md`）而桌面 14px。参考里两者都是 14/16 的同一级；这条是手机密度参考（`docs/ref/mobile-reference-*`）的一部分，改动需连带动 `mobile-reference-alignment` 一族断言。
5. **`聊天 / 辅导` 分段控件**保留（产品差异），但它和顶栏模型触发器构成了 ChatGPT 首页没有的两组控件。
6. **239 处原生 `title=`**、**9 个自建 `role="dialog"`**、**22 处 `!important`**、**侧栏横跨 4 个 CSS 文件共 3,799 行**。这些是结构性债务，按上一轮计划属于第 5–6 期，本轮未动。
