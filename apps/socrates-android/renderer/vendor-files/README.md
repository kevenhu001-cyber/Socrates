# Android renderer vendored heavy renderers

本目录保存 Android 工具渲染器使用的重型 UMD bundle。它们由
`apps/socrates-android/renderer/` 的 esbuild 打包流程引用或复制，不再依赖已删除的
legacy `frontend/` 树。

## 文件

| 文件 | 用途 |
| --- | --- |
| `plotly.min.js` | Plotly 图表沙箱渲染 |
| `mermaid.min.js` | Mermaid 图渲染 |
| `echarts.min.js` | ECharts 图表渲染 |
| `katex/katex.min.js` / `katex/katex.min.css` | 公式排版 |
| `highlight.min.js` | 代码高亮 |

这些文件是第三方发布物的本地副本，不手写补丁。升级时必须同时升级
`renderer/package.json` / lockfile 中对应的 npm 依赖或明确记录版本来源，并运行
Android renderer bundle 构建与 `tools/sync-sdk-icons.mjs --check`。
