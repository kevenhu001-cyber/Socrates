# 六个标准场景

2026-12-15 · 生产前端源码版本 `50b1a8a36` · T3 浏览器 · 英文 · Modern · 本地模拟账户。此批记录产品现状，待决差异见[审计](../audit/README.md)。原图随评审附件 `socrates-baselines.zip` 交付，禁止提交截图到 Git。

| 文件前缀 | 路由 | 等到这些内容同时可见再拍 | 核对重点 |
| --- | --- | --- | --- |
| home | `/` | Chat 已选、Ready when you are.、空编辑器 | 问候中线、工具触点、语音入口 |
| chat | `/chat/local-stub-derivative` | 导数讲解、公式、Python 代码和表格，活动折叠 | 使用默认滚动落点，检查追问栏与正文 |
| library | `/library` | Suggested、模板预览、空资料库 | 预览加载完成，手机模板横滑 |
| projects | `/projects` | No projects yet、Create project | 桌面标题同行，手机右下入口 |
| learning | `/learning` | Exercise center、两项计数为零、Start tutoring | 窄屏操作换行及空态位置 |
| settings | `/settings` | 桌面 General 内容，手机分组目录 | 搜索为空，当前分区与返回入口一致 |

## 复测

1. 在 `frontend-next` 运行 `FORCE_LOCAL_AUTH_BYPASS=1 npm run dev -- --port 5193`，打开本地 5193 端口。确认账户为 Local Dev，使用干净的浏览器配置，关闭隐私提示。勿使用真实账户采集。
2. 将应用外观显式设为 Light 或 Dark，检查根元素的 `data-mantine-color-scheme`。应用默认深色，单切系统配色可能无效。保持侧栏展开、模板未关闭、默认字号和缩放。
3. 桌面 1440×900、手机宽度 390×844 各拍浅深两套，320×700 补浅色。逐个直接打开上表路由，等待字体、样例数据、预览和过渡完成。检查页面内容，排除骨架、热重载、错误遮罩。只拍可视区，保留原始像素。
4. 文件名为 `前缀-视口宽度-light.png` 或 `前缀-视口宽度-dark.png`。本批原图为 2 倍像素，例如 390×844 对应 780×1688。对照时先统一像素比例，再比较边缘与换行。
5. 用浏览器读取元素的 getBoundingClientRect 和 getComputedStyle。对比旧记录时先核对路由、数据、字体和主题，再解释位置变化。新增参考需经过人工审核，禁止用重新截图直接消除失败。

[数据清单](measurements.jsonl)每行对应一张原图。viewport 为 CSS 宽高，overflowX 为根滚动宽度减视口宽度，sha256 校验附件。elements 每项依次是标签、可见文本片段或名称、四舍五入的 [x,y,宽,高]、[字号,行高,字重]、计算背景色、圆角。仅选择关键元素。透明背景需与父级合成。哈希只验证文件完整性，不能作为跨设备像素阈值。
