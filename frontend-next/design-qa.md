# Socrates 网页聊天视觉复核

2026-12-12。实现位于 frontend-next/app/routes/workspace.tsx、app/features/chat 和相应的 CSS Modules。本地预览使用 Local Dev 模拟数据。

## 对照图和视口

用户提供的文件保存在 %TEMP% 下。按 3 倍密度换算为 CSS 像素。系统状态栏不在网页内重画。

- 侧栏 codex-clipboard-df779566-4b4f-41c6-b500-695e3e591398.png，1200×2551，约 400×850
- 首页 codex-clipboard-baeff10f-66ca-41ff-a00f-a44c9614e286.png，1200×2535，400×845
- 科学题 codex-clipboard-17a2de55-5ee4-4fa7-a7d7-94684906ef05.png，1200×2670，400×890
- 工具进度、连续调用、混排、搜索中和完成态依次使用以下 JPG，均为 1200×2670，400×890
  - codex-clipboard-32fe4c79-52b4-409c-815c-cee8662a4b4c.jpg
  - codex-clipboard-c2741085-35de-4a30-b972-cc8b59072c06.jpg
  - codex-clipboard-e71586fd-1eb5-4f32-b0a3-d527a84322cd.jpg
  - codex-clipboard-e71b226d-c171-4016-b270-a78151782f32.jpg
  - codex-clipboard-904cce18-f45d-456b-8bfb-97af68130c22.jpg

## 全屏与局部复核

浏览器截图在本机 test-results/mobile-review/，不提交生成文件。Playwright 按 1× 捕获，像素尺寸等于 CSS 视口。中文交互另用内置浏览器 400×850 逐帧目测，在 773×781 核对桌面标注位置。

| 范围 | 最初问题与改动 | 复查依据 |
| --- | --- | --- |
| 首页和输入 | 收起状态改为 48px，水平留白 5%，两行问候置中，三项导航 | mobile-home.png、mobile-home-editing.png、mobile-tools.png，390×844。手机键入时扩展，发送后恢复单行和蓝色停止按钮 |
| 导航 | 手机功能行原有固定高度截字。改为至少 60px 并允许换行。隐秘聊天移至右上 | 中文抽屉的主页、学习中心、更多和底部新建均完整。773 宽时隐秘聊天图标中心约在 x=747。桌面深浅色见 chat-glass-desktop-dark.png 和 chat-glass-desktop-light.png，1280×850 |
| 工具和插件 | 在正文位置显示静态图标、灰色步骤和可展开来源，减少重复回调 | 本地发送 SVG 演示，看到搜索中、两个站点标签和 GitHub 行，完成后可展开来源，历史标题变为“用切线理解导数” |
| 科学题 | 完成时切换渲染器使图像被裁切。普通 SVG 继续使用隔离的响应式绘图容器。工具网格改为允许缩小，避免交互图超出右边界 | 内置浏览器确认坐标轴、两条线、切点和公式完整。science-dark-390.png、science-light-390.png 为 390×940，science-dark-1280.png、science-light-1280.png 为 1280×940。复查窄屏图表两侧边缘可见 |

保留 Socrates 名称、学习中心、模型和听写功能。网站无图标时用首字母。参考图中的具体内容用本地示例替代。只验证模拟调用和浏览器视口，未接入外部账号或实机键盘。

最后一次检查发现开发版 OpenUI 调试按钮会挡住手机发送键。窄屏隐藏它后，science-light-390.png 右下角已无调试覆盖，发送和分段 SVG 断言均通过。科学题浏览器用例没有捕获页面错误。前后端类型检查、传输测试 12 项、服务端协议测试 13 项、workspace.spec.ts 中 7 个不同场景通过。

final result: passed
