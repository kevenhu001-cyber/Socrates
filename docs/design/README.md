# 设计资料归档

> 状态：历史资料索引。本目录**不是**现行视觉规范。
>
> 2026-12-27 起，生产 Web 前端的当前合同是根目录
> [`DESIGN.md`](../../DESIGN.md)、[`frontend-next/AGENTS.md`](../../frontend-next/AGENTS.md)
> 与 [`frontend-next/design/COMPONENTS.md`](../../frontend-next/design/COMPONENTS.md)；
> 决策原因见 [ADR 0033](../adr/0033-heroui-native-visual-system.md)。
> 若本目录任何文字与这些文件冲突，以当前合同为准。

2027-01-01 升级补充：[参考研究](design-research.md) 与 [设计系统实施映射](design-system.md)。根目录仍是唯一规范权威。

本目录其余历史材料：

| 文件 | 现在的作用 |
| --- | --- |
| [`claude-mobile-reference.md`](claude-mobile-reference.md) | 2026-12-22 的第三方界面观察与截图证据。可引用其中的排序、留白、层级观察；其中的色值、几何、气泡和 launcher 结论不再是约束。 |
| dated audit/reset documents | 当时审计或清理过程的不可变快照，用于理解历史，不用于评审当前界面。 |

## 已退役的旧约束

以下 2026-12-25 方向已由 ADR 0033 取代，不得再作为 Web 前端评审依据：

- navy 用户气泡作为品牌例外；
- 彩色 launcher/启动格作为独立图标语言；
- More 页桌面与移动使用两套入口视觉；
- 以手工色阶、半径、阴影和控件覆盖代替 HeroUI 原生状态；
- 将第三方截图测量值当作 token 或像素权威。

仍然有效的只是更一般的产品判断：内容优先、chrome 安静、复杂过程渐进披露、深色画布保持真黑、学习与图表内容可以拥有自己的语义色。这些原则已经由当前 `DESIGN.md` 以 HeroUI 原生方式承接。
