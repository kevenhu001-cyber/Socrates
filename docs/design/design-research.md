# Socrates: design research — 2027-01-01

Baseline: production Web main `95acbffd7c4024dc809dd642d03dc3cef8ba77ea`; React Router/React, HeroUI 3.2.9, assistant-ui, existing TypeScript tokens and native Android Compose. The old frontend is not shipped. Research precedes implementation. These are **observations of accessible public visual demos** and original adaptations, not source-code or exact easing extraction. No external artwork, media, brand treatment or code is copied.

## Baseline audit

Production build passed; browser opened actual compiled app against expressly test-only API fixtures. 5 viewport sizes (1440×900, 1280×800, 768×1024, 393×852, 360×800), each in light and dark. 180 baseline captures cover 18 states: home, tools, model, multiline composer, draft attachment via actual file input, rich response, code/math, citation, source preview, collapsed/expanded tool trace, navigation, settings, confirmation modal, resized keyboard-like viewport, live stream/tool, live thinking, settled response. Browser screenshot evidence retained separately (per repo rule no screenshots in Git). The simulation doesn't prove a physical Android IME or provider performance. Initial mobile targets for model/settings/sidebar were incorrect desktop-only locators; corrected to native mobile dialog, button and drawer and re-captured 4/4. Model and stream data synthetic but rendered through actual app, not substituted UI.

Key findings from screenshots/DOM:
- Composer has 26–28px simple shape, but computed background is solid in both themes (blur none), despite frosted tokens existing. Dark edge is too bright, light elevation heavy. 393 and 360px multiline first-line text can intersect expand glyph; restore reserved end space. Attachment segment is bulky and the menu can clip lower rows (scroll needed; preserve access).
- Desktop home 768px reading measure is good; normal response/code/table/math retain open canvas and existing contents, avoid adding cards. Current 17px body/menu15 ladder not identical to product contract.
- Model has predictable two-page picker, but mobile sheet and desktop overlay material/spacing merit harmonization; don't create an alternative picker.
- Current tool trace already merges work but failure and latest status can compete for attention; keep true status and recovery discoverable, avoid raw diagnostic leaking and duplicate rows.
- Sidebar groups/labels align but muted empty row is faint; title label density and tap targets need review. Settings rail has pronounced white/gray fog and blue selected sliver/inset outline distinct from neutral main rail. Simplify selected state without removing glass.
- Phone at 360×800, desktop at 768 tablet width, and keyboard-height resize require stable editor and control spacing; no document-wide overflow observed in primary captures. Settings account preview fixture lacks usage endpoint and displays a legitimate load error, not proof of production failure.

## Observed reference works (15 requested, plus 3 explored; all named works accessible and video rendered)

# Composer, glass, mobile and morphing research
Date: 2027-01-01, latest Socrates baseline inspected for source ownership `95acbff`.

## Verification and evidence
All five named Saved Design detail pages opened in real Playwright Chromium (1440×1000; each navigation HTTP 200). Full page screenshots are in each named evidence folder. Videos hydrate after Framer's initial static poster; some early screenshot captures show a blank placeholder or the same poster. Those were **not used as motion evidence**. The loaded public video URLs were observed through the page media elements and/or page's matching artwork media source. The legacy Bunny video host requires the referring web page; the media was loaded with the normal `https://saved.design/` Referer. Actual video files decoded successfully, and visibly different frames sampled chronologically (12 per video, 22 for the primary tray). The `visualN-sheet.png`, `tray-sheet.png` and timestamp PNGs show actual decoded media, not the initial poster. This is review of videos, not an interactive original prototype; precise CSS timings, easing curves and source code are not supplied by these works. Do not imply measured original CSS or copy original imagery/designers' assets into Socrates. The source videos are only reference evidence.

## 1. Flo — Chat Input Tray (primary)
https://saved.design/works/flohoeller-chat-component-interaction

Observed 6.67 s clip, 22 frames (0.15–6.45 s), inspected `flohoeller-chat-component-interaction/tray-sheet.png`.
- 0.15–1.95 s: fixed warm off-white/gray tray, subtly separated white inner input card. The placeholder is above the tool row; + icon then hand glyph and “Request approval”, low-contrast gray. Lower tray edge exposed below with three small colorful **service logos** then “Connect apps”. No repeated large capsules. Small icon-to-label gap, generous horizontal padding relative to control size. Main card left edge and outer tray left edge share alignment.
- 2.25 s: lower row fades away; 2.55 s: raised input card has slid **down** within the same fixed-perimeter tray, revealing top row with single cyan folder glyph and “Select a project”; placeholder and tool row move together with the card. Outer perimeter/left alignment stay in place.
- 3.15–4.65 s: cursor hovers actual permission control in-place. 4.95–5.25 s: label becomes red “Unrestricted access” in a light-red restrained rounded background; + and other elements remain in place. Only a significant status uses color.
- The reference crop cuts off the right edge/possible send control. Do not infer that detail or create nonexistent functionality.
- Adaptation: composer remains one primary surface with glass gradient; an outer context tray is visible only when existing project/connector/status context is actually available. If no context, no empty faux tray, no fake permission switch. Keep current expansion-menu shape/behavior, existing inputs and send/stop/voice actions, attachment capability and underlying session/draft state. Context rows share icon/text baseline and surface radius. Prefer stable anchor / predictable inline row transition to separate disjoint floating cards or ornaments. CSS transform on translated part plus opacity on context, ~220–300 ms (recommendation, not measured reference timing), reduced-motion immediate. Permission danger color only for existing true state; no invented authorization UI.

## 2. Jaimin — Liquid Glass Chat App
https://saved.design/works/jaimintf-liquid-glass-chat-ui

15.07 s video; inspected `jaimintf-liquid-glass-chat-ui/visual0-sheet.png`.
- 0.60 s: compact avatar stack to the right of Messages title, small + white circular action; white pill search field with light gray page behind, compact segmented filters, no dividing cards between conversation rows.
- 1.81 s avatar group begins separating; 3.01 s expanded four horizontal avatars above search; main list shifts down naturally rather than replacing whole view. No persistent extra home decoration.
- 4.22–5.42 s: contact selection sheet overlays the existing list with subdued/dimmed backdrop. Sheet has one clear title, close icon, search and simple avatar rows. At 6.63 s, conversation shows white/light neutral messages and low-contrast pale gray-blue outgoing messages; lower composer is a white horizontal capsule with + and an adjacent circular send action.
- 7.83–9.04 s: image transitions from rounded inline content to larger image view under a simple header. 10.25 s: short action overlay on image, visually adjacent only when needed. 11.45–12.66 s: keyboard visible; composer sits immediately above keyboard and remains horizontal, without losing draft. 13.86 s: keyboard gone and new content is in scroll continuation.
- Adaptation: restraint, single selected-state visual, neutral palette and soft tonal surfaces. Translucent floating navigation/search and composer on phone only, existing gradient remains. Preserve contrast (do not simulate lens distortion atop text); edge reflection is subtle only on glass; rely on surface tone, not heavy white outlines. Overlay modal dim uses current app controls and semantic focus handling. Keyboard bottom anchor should be verified rather than faked in browser.

## 3. Tobias Whetton — Known Chat Input
https://saved.design/works/tobiaswhetton-known-ai-chat

13.30 s video; inspected `tobiaswhetton-known-ai-chat/visual0-sheet.png`.
- 0.53 s: dark charcoal surface, one compact low-contrast dark gray capsule for “Tell us about yourself…”, tiny round arrow on right.
- 1.60 s: chat page, separate round + action to left of a rounded, slightly highlighted input field with arrow; body content and input region use slightly different neutral tones. 2.66 s: horizontal navigation motion, incoming content and composer maintain the same bottom anchor; plus disappears into outgoing slot/field boundary. 3.72 s returns to single capsule on profile page.
- 4.79 s: crossfade of placeholder text across shape transition; 5.85 s: + becomes × in the same circle; small adjacent two-row menu (“Take Photo”, “Choose from Library”), softly blurred neutral gray panel with icons at consistent baseline; no heavy bordered rows or scrollbar. 6.92 s collapses toward opener.
- 7.98–9.04 s: keyboard opens, composer remains immediately above it; the plus and send action remain on one row, no full-screen refresh. At 10.11 s keyboard dismissed; 11.17–12.24 s page/input morphs back to single capsule.
- Adaptation Android/phone: use existing input plus/send actions; one fixed 40–48 dp touch-target lane aligned to field with visual size around 30–36 dp; preserve conditional states rather than duplicate row wrappers. Keyboard inset drives whole composer bottom anchor, no second independently animating bottom margin. Stable +→close shape only within existing actual menu open state; short popup easing, low-shadow surface. Deep-gray on charcoal, not invisible tones. Maintain app's own text, shape, feature set and focus semantics.

## 4. Erik — Grok Bot Chat Morph
https://saved.design/works/flowstated-grok-bot-chat-morph

9.00 s; inspected `flowstated-grok-bot-chat-morph/visual0-sheet.png`.
- 0.36 s: small Maps app chip; 1.08 s expands into one inline message field while app icon stays on left; light translucent field with microphone and circular blue action. 1.80–3.24 s typing, send icon changes at entered text without rearranging other controls.
- 3.96 s mini chat shell opens around same interaction, input remains fixed at bottom, top chrome/minimal icon controls appear; user bubble with Maps icon; simple tiny icon + “Working on it” status on left. 4.68 s status stable, 5.40 s actual reply bubble replaces status, 8.28 s returns to chip.
- Adaptation: borrow continuity, not branded blue color/visual cloning. Keep semantic element/focus/event ownership stable during empty-home→conversation and send/stop/voice state changes. Use controlled state transition on stable slot; when whole panel expands, animate only meaningful movement/size with layout preservation and reduced-motion fallback; no fake progress. Do not attach our separate chat to map chips just to copy demonstration.

## 5. Evan Coutre — Seasonal Prompt Boxes
https://saved.design/works/evancoutre-seasonal-prompt-boxes

Four separate current page videos, 6.28 / 8.18 / 12.88 / 10.95 s. Inspected all four `evancoutre-seasonal-prompt-boxes/visual{0,1,2,3}-sheet.png`.
- Winter: 0.25–3.27 s thin frosted upper edge and floating flakes over dark box; 3.77 s first character activates high-contrast white arrow instead of dim disabled arrow; typing clears much of interior frost by 5.78 s.
- Spring: 0.33–2.95 s greenery/flowers concentrated around upper edge, lower + mic and arrow stay constant; typing at 3.60 s replaces placeholder, arrow brightens, frame does not jump; 6.87 s input complete.
- Summer: 0.52–5.67 s tinted water-like upper highlight with ray reflection and animated fish-like details; input text appears 6.70 s without moving controls; 11.85 s complete.
- Autumn: 0.44–4.82 s orange foliage around upper edge, scattering under pointer; text changes to active state without moving the +/mic/arrow. 10.07 s complete.
- Adaptation: stable basic shape across visual states, semantic send enablement and localized restrained material response. **Do not implement** seasonal particles, snow, foliage, large color glow, or webcam-like decoration: contrary to user brief. Keep optional existing neutral glass gradient and unobtrusive highlight, no continuous runs merely for decoration.

## Mapping to current source (baseline 95acbff; read-only identification)
- Web composer parent/UI lifecycle, queue/send and connectors mounting: `frontend-next/app/features/chat/ChatPage.tsx` (sendControl around 1623; ComposerConnectors mounting around 2171). Styling owners `frontend-next/app/features/chat/chat-composer.css`, `composerUi.module.css`; menu owners `composerMenus.module.css`, `composerTools.tsx`; attachment owners `ComposerAttachmentList.tsx`, `ComposerAttachmentCard.tsx`; real connectors `ComposerConnectors.tsx`; model picker `models.tsx`.
- Shared component package: `packages/ui/src/composer/ComposerFrame.tsx`, `ComposerControls.tsx`. Confirm active imports before editing; don't edit legacy `chat-demo/` expecting current frontend visual change.
- Native Compose: `apps/socrates-android/app/src/main/java/com/socrates/android/ui/SocratesApp.kt` private `Composer` around 1302, `ComposerActivityStrip` around 1446, `ComposerActions` around 1519, `VoiceComposer` around 1588. Event/persistence logic owner `ChatViewModel.kt`; interaction helper `ChatComposerInteraction.kt`; prompt and tests `ComposerPrompt.kt`, `ChatComposerInteractionTest.kt`, `ComposerDraftScopeTest.kt`.
- Implement in existing architecture, not a second parallel input. This report contains no production code edits or claims of native device testing.


---

# 对话、工具、Agent 与侧边栏研究（2027-01-01）

**取证方式**：以实际 Chrome 浏览器访问全部五个 Saved 详情页并观察媒体渲染。五个作品均可访问、视频均可播放；全部观察多个时间点。独立 Playwright 访问 Saved 遇到 `net::ERR_EMPTY_RESPONSE`，因此实际视觉研究来自云 Chrome，不根据标题推测。下列时间是截图前读取播放器 `currentTime` 的近似值（渲染截图会有少量延迟），不是逐帧精确测量。静态海报与实际视频均观察到；演示是预录视频，未声称操作了原型或测得其实际 CSS/Spring 参数。证据截图仅用于设计研究，不导入产品或复制素材。

## [AI Chat With Sources — Maxim Kuznetsov](https://saved.design/works/disarto-max-ai-chat-interface)
- 视频 15.13s，实际帧：1.06s 首页打字，3.59s 已发送用户气泡，6.25s 执行步骤，7.11s 压缩状态，9.71s 正文流式，12.29s 完整来源和操作栏。文件 `sources-*.jpg`。
- 演示在页面中央保持单个小助手容器，顶部只有小图标与 Assistant，输入区底部固定；AI 正文是白色开放区域，不是独立大气泡，用户气泡是轻灰底。
- 6.25s 真实工具画面中，当前动作 "Cross-checking dates..." 用单行状态标记；下面沿轻细竖线展示 Search / Reading 4 sources / Cross-checking dates 三行，已完成行只用简洁对勾与灰字；没有单独工具卡片。7.11s 收敛为小号、灰色、带 chevron 的 "Thought for 3.6s"。相同位置自然接续答案。
- 9.71s 正文随生成逐行出现，尾部有很短的模糊消散效果。建议保留可读性优先的稳定渐进输出，避免整段反复 blur 或为演示特效牺牲低端性能。
- 12.29s：正文内部小号数字引用、紧随相关段落的 2×2 紧凑来源网格。每项为浅灰填充、约 8–12px 视觉圆角、彩色浅底来源缩写标记、单行截断的标题、域名、右侧小序号。最下操作栏只剩低对比复制/赞/踩/再生。发送/停止按钮占据相同位置。
- **Socrates 对应**：`frontend-next/app/features/chat/Transcript.tsx`、`ToolRunTrace.tsx`、`turnActivity.module.css`、`chat-thread.css`、`chat-transcript.css`、`Markdown.tsx`、`Sources.tsx`、`frontend-next/app/ui/ai/EvidenceCitation.tsx` / `citation.module.css`。优先统一行高和小状态图标、压缩历史动作、让正文宽度和行距稳定、真实 favicon 与域名保留、降低操作栏视觉权重。现有引用关联 Source ID / URL、查阅权限、失败和重试状态不变；不要新造来源或固定四条、不要伪造思考时长。若已有来源列表可满足简明性，不需要仅为了追求参考外观再做一套卡片。两列仅宽度足够时使用，手机一列。

## [Swappable Prompt Tools — Flo](https://saved.design/works/flohoeller-ai-lead-generation-interface)
- 视频 8.02s。观察起始 ChatGPT / Slack 内联标记；约 0.85s 模型浮层，2.28s 已换 Claude；4.59s Slack/ClickUp/Notion/Airtable 浮层，5.36s hover ClickUp，6.14s 替换完毕。文件 `swappable-tools-*.jpg`。
- 上一层是选择项目的浅灰表面，内层是白色输入卡；正文里仅工具名称所在片段带柔淡色底、官方品牌图标和文本，工具片段和句子共享基线，整体不新增一排大控制。
- 浮层依片段出现，靠近触发点，圆角与输入表面相称；每行左边品牌标记，主文字后附淡色连接状态，次行简短可执行目的。选中/hover 用低对比灰色填充，列表边界轻。选中后仅对应片段替换，其他文字无跳动。Request approval 与加号并列，图标+朴素文字；并没有证明权限后台行为。
- **Socrates 对应**：`frontend-next/app/features/chat/ComposerConnectors.tsx`、`composerTools.tsx`、`composerMenus.module.css`、`models.tsx`，现有 `features/plugins/connectorMarks.ts` 与 `ui/ProviderMark.tsx` 优先复用。借鉴靠近触发点的连接器/模式菜单、紧凑状态文字和统一左侧图标轨道；已接入与未接入必须来自真实数据。不要把现有文本输入重写为富文本 token 编辑器作为纯视觉升级，更不要增加虚构连接器、连接状态或权限功能。

## [AI Agent App Screens — Flo](https://saved.design/works/flohoeller-ai-agent-app-screens)
- 视频 15.40s，页面初载先展示真实海报，随后播放；6.41s Connecting、8.55s/10.26s Your tools are connected / Done。文件 `agent-app-screens*.jpg`。
- 左屏图像结果用清晰状态、结果横向轻滑、简短正文和底部黑色 Save image 主操作。中屏采用灰色遮罩和白底圆角底部面板；上方三枚真实工具标记交叠，下方只有「Pick a tool」「Set a budget」两步信息及「You can disconnect a tool at any time」。连接时主按钮从 Connect 变为 Connecting…，成功时面板高度自然收敛，正文替换为明确结果和 Done；业务预算数值只存在于演示，不移植。右屏只是 Agent 卡轮播与订阅宣传，不作为 Socrates 主要操作页面复制。
- **Socrates 对应**：`frontend-next/app/features/plugins/PluginsPage.tsx` / `plugins.module.css`、`features/chat/ComposerConnectors.tsx`、`ui/Drawer.tsx`/ `Modal.tsx`。保留真实连接/错误授权行为，复用唯一明确主操作、辅助链接、稳定等待状态与成功反馈；不加入订阅宣传、Agent 虚构内容或每页大面积视觉装饰。Android 对话工具操作可参照同一信息层级。

## [Sticky Agent Widget — Bryce](https://saved.design/works/bryceking-persistent-agent-widget)
- 视频 9.80s。0.04s 底部吸附，1.34s 从边缘拖开；2.33s 右侧吸附；4.26s、5.29s 看到半透明列表面板（标题分组、短标题和第二行摘要、右边搜索/加号与小计数）；8.30s 另一次观察看到同一表面内对话与小输入框。文件 `sticky-agent-*.jpg`。
- 小黑色圆润数字控件有一圈细状态指示，可拖动并贴着视窗边缘改变轮廓。展开后同位置的轻玻璃 panel 展示实际对话分组与短预览，面板透出环境色而正文仍清楚。不要将装饰光环误认为真实进度百分比。
- **Socrates 对应**：`frontend-next/app/features/chat/ToolRunTrace.tsx`、`Transcript.tsx`、`turnActivity.module.css`、`features/tasks/TasksPage.tsx`、`routes/workspace.tsx`。只有任务数据真实存在时显示简短后台状态、保持同一入口可逆展开/合并；目前应优先清爽行内活动和现有任务入口，不新增会遮挡对话或和移动键盘冲突的全局悬浮窗口。采用已有容器的圆角 morph、淡玻璃和轻状态点，不复用原作外部图片或虚构任务数。

## [Notion Agents Sidebar — Laura Sandoval](https://saved.design/works/laurasideral-notion-agents-sidebar)
- 视频 7.03s。0.96s 展开导航；3.96s（另一次 2.64s）历史列表滚动、Yesterday/Last week 分组可见；4.37s Agents 与 Pinned 可见；6.32s 前景聊天面板横向移动；6.66s 聊天关闭导航状态。文件 `notion-sidebar-*.jpg`。不同采样轮次实际画面可能略错后一个瞬间。
- 前景是白色聊天面板，打开菜单时它沿 x 轴右滑，露出浅暖灰的侧栏，前景左边缘保留大圆角，右侧仍可见一小部分内容，未重载整页。不夸张缩放，无强遮罩。
- 导航顶部 Chats + 小账号图标；Agents 分组选中成员用轻灰长条圆角填充，品牌头像列宽一致；Pinned、Today、Yesterday、Last week 用单行低对比分组标题，行间不加分界线，长会话标题自然省略，必要时右侧显示小蓝状态点。底部固定黑色 + Chat 和圆形搜索，不随列表滚动。
- **Socrates 对应**：`frontend-next/app/routes/workspace.tsx`（SidebarProjects 与实际历史/导航渲染）、`workspace.module.css`、`workspaceSearch.module.css`、`ui/Drawer.tsx`、Android `apps/socrates-android/app/src/main/java/com/socrates/android/ui/NativeSidebarSurface.kt`。保持现有历史分组、收藏、搜索与真实 Agent/项目能力，精炼视觉密度，统一 icon/text 基线、键盘与触屏焦点；移动抽屉优先连续侧滑并保留焦点回归、滚动位置、Escape 与减少动态效果。勿把桌面抽屉照搬成手机导航，勿把原作 Agent 数据硬编码。

## 汇总：共同原则
1. 复杂能力按需揭示，一个可用表面承载状态转换；当前操作比历史项更明确。
2. 只有真正可执行的主要动作使用高反差；半透明、灰填充、品牌色仅服务于区分与定位。
3. 内容优先、稳定的垂直节奏；标题截断而非挤压操作，视觉图标小于其真实可点击区域。
4. 不把视频镜头、演示文字和假数据作为产品规格；所有运行状态、权限、引用、连接器与任务必须忠实于真实后端。


---

# Visual reference research — voice, upload, selection, theme and discovery

Observed in a real cloud Chrome browser on 2027-01-01 (UTC+08). All five assigned work pages were accessible, and their embedded video players actually loaded. Scrubbed or paused the native page player at different times and captured the rendered screen; these are **recorded concept demonstrations**, not functional implementations or proof of underlying APIs. No media was copied into product code. Screenshots in this evidence folder remain research only. Shell Playwright's initial network attempt produced ERR_EMPTY_RESPONSE; actual cloud Chrome succeeded. Motion timestamps refer to the source videos, not measured implementation animation durations. Some temporary seek frames loaded late; only use the clearly distinct stable frames described below.

| Reference | Actual observed visual/motion | Socrates design takeaways |
|---|---|---|
| [Voice Conversation Card](https://saved.design/works/studiobakers-voice-ui-motion) — Bakers Studio | 15.1s video. 1.15s: white compact card with large softened corner, left status “Speaking” in orange, muted gray Close action at right; 2-layer flowing orange ribbon across middle; 2-line transcript dark-to-gray word progression; four uniformly spaced pill buttons along bottom with disabled end-call in gray. 8.94s: same geometry, “Listening” black; ribbon profile changes, new transcript, controls retain same position. 13.88s: speaking, lower-left chat action dark-filled when active, previous transcript turns gray. | Voice composer: stable control slots and a single truthful status; status/transcript lead, not decorative effects. Abstract low-motion meter scaled from **real audio** only, monochrome ambient material rather than orange ribbon; inactive/mute state needs explicit indication and functioning actions. Width/height stability and reduced-motion fallback. |
| [Voice Note Summarizer](https://saved.design/works/moguzbulbul-voice-note-summarizer) — Oğuz B | 15.6s video. 5.73s: black mobile thread, compact dark message with circular play button, waveform and muted duration 14:07; short outgoing text. Later close-up shows 31:26 additional voice message with play/duration. 10.25s: same thread transforms into a luminous rose/black summary block with new text revealed and original message context still present. Another observed playing frame showed a blue summary, two choices and press state. | Native voice message: keep duration and play position, summary is a **user-triggered** transformation with real summary/result and actionable replies only when provided. Retain source audio, use tonal fills, avoid copying the oversized neon border or suggested-reply mock. |
| [CreateUI Segmented Control](https://saved.design/works/itschatt-segmented-control-system) — Chatto | 10.3s video. 0.92s: icon-only theme, 1D/1W/1M/1Y/All, count chips, billing, and Overview/Analytics/Reports on pale-gray tracks. White selection travels between bottom sections with changing width and gentle shadow; purple compact selected fill for period. 5.09s: 1Y and Overview selected, 9.16s: billing selection from Yearly to Monthly with discount badge remaining beside Yearly. | Settings/model modes: one shared moving selection surface, no independent per-tab zoom/fade; controls in fixed slots, consistent 8–12px corner, clear selected text contrast; neutral white/light gray or charcoal fill rather than purple, accessible selection semantics and keyboard roving focus. |
| [File Upload Component](https://saved.design/works/096-itschatt-file-upload-component) — Chatto | 15.1s video. 1.08s: same white file row, green XLSX icon, title, 3%, bytes, pause and remove; thin bar. 5.00s: progress 65%, pale lavender filled width and thin matching bar. 6.00s: paused 65% and byte count stable, progress becomes dark gray/play resumes. 6.58s: uploading same 65%, tint returns. 13.39s: completed with check + “2.3MB” row, underneath light “Change” and dark “Download”; red delete. | Existing Composer attachments: fixed thumbnail/icon, title ellipsis, compact truthful status and remove; actual progress when server supplies bytes; indeterminate else; only expose pause/resume/download if supported. Progress transition via transform, stable row before/after, neutral tint and semantic green/red only where useful. No oversized nested cards for ordinary uploads. |
| [Eclipse Theme Toggle](https://saved.design/works/sergizal-eclipse-theme-toggle) — Sergi Zal | 12.42s video. 0.88s: bright neutral environment, moon left and glowing sun right on one capsule track. 3.36s: eclipse complete with spiral particles and dark environment transition. 5.01s: moon dark, subtle ring and background stars almost stationary. 10.11s: bright state restored. | Theme selection: continually preserve thumb/icon geometry and soften surface transition; users can identify change instantly. The particle scene is artistic and should **not** be reproduced in settings, which needs low-cost short token-based transitions and reduced-motion. |
| [Prompt Box Attachments](https://saved.design/works/heyrico-archive-interface-exploration) — Rico (added discovery) | Static image. Two treatments: Option 1 compact chips (small file type icon, file name, ×) in a distinct slim tray _above_ input; option 2 detailed file cards with inline counts or thumbnails beneath editor. Input and bottom tool row stay continuous. | Use compact tray for common attachments and richer previews on deliberate expansion/large files; no mandatory extra height for text-only. Existing remove behavior and focus remain. |
| [Alpaca Prompt Menus](https://saved.design/works/heyrico-astra-agent-interface) — Rico (added discovery) | Two actual static images. First plus menu has search followed by one row per mode (colored icon, title, succinct explanation), one separator then Files / model / MCP; second menu is grouped Best/Other, selected item low-contrast rounded fill, recognizable provider icon left, no badges except selected model's effort on trigger, black send circle. | Model chooser: organized groups based on real product information/favorites, neutral selected row, recognizable icons, concise supporting descriptions only where needed. Tools menu: grouped actions, search if necessary, single divider. Do not invent ranking, “Best” or unavailable modes. |
| [Integrations Settings Panel](https://saved.design/works/shedsgns-integrations-component) — Juliette (added discovery) | 7.07s video. 0.96s: dark monochrome list; small grouped Account/Apps; colorful recognizable provider app icon 36-ish in shown scale; name and secondary device/time/status; right aligned switches. 2.92s: last row switch changed from off to on, tiny status spinner/text; 6.04s all switches on and connected just now. No row reposition. | Settings integration rows: separation through group and spacing, fixed trailing control, stable status line, real connecting/connected/error state, no optimistic false “connected”. Yellow accent in reference is not necessary. |

## Active discovery

Visited actual saved.design home grid and interacted with its live search combobox using all 15 supplied keywords, including the requested multiword phrases. Read the visible suggestion panel and captured a screenshot of every query. Raw result data is `search-results.json` (search suggestion results, not exhaustive entire gallery search results). Assistant and Command Menu returned no suggestion links in the observed UI, not a claim that those subjects are absent from the gallery.

- AI: AI Agent App Screens, Loop AI Crew Onboarding, AI Company Motion Posters
- Chat: Grok Bot Chat Morph, Known Chat Input, AI Chat With Sources
- Agent: AI Agent App Screens, Psst Desktop Agent, Note-Taking Reading Agent
- Assistant: no suggestions
- Prompt: Seasonal Prompt Boxes, Prompt Box Attachments, Alpaca Prompt Menus, Swappable Prompt Tools
- Input: Voice Input Library, Known Chat Input, Chat Input Tray
- Sidebar: Notion Agents Sidebar, Sidebar Dot Navigation
- Search: Jev Visual Search, Search to Siri Animation
- Glass: Liquid Glass UI Kit, Glisse Liquid Glass Components, Frosted Glass Folders
- Settings: Integrations Settings Panel
- Dropdown: Pixel Burst Dropdown, Squishy Dropdown Components, Invite Dropdown Menu
- Motion: AI Company Motion Posters, Dslop Motion Concept, Circuit Brand Motion
- File Upload: File Upload Component, File Upload Card
- Voice: Voice Note Summarizer, Dotted Voice Orbs, Voice Input Library, Voice Agent Monitor
- Command Menu: no suggestions

Of the extra results, I opened and visually studied Prompt Box Attachments, Alpaca Prompt Menus, Integrations Settings Panel because they directly address the highest-priority composer and settings goals. Other suggestions are leads only, not claimed as studied. See adjacent PNG evidence; no third-party source assets enter Socrates.

## Iterative acceptance record

All rounds below were run on the compiled Web app, using test-only deterministic account/model/file/stream fixtures, not a substitute UI or live provider. Static screenshots use the same viewport and state as the baseline; live screenshots replay actual frontend transport events. Evidence is kept outside Git; capture identifiers below describe the delivered review archive.

| Round | What the visual review found | Changes made |
|---|---|---|
| Baseline (180 screenshots) | Glass was overridden, multiline affordance could overlap the first line, reading and control scales differed, settings rail had a different selection color | Establish existing HeroUI token ownership and component targets |
| 1 (180 screenshots) | Mobile inset, attachment density, and tablet settings alignment required another pass | Align editor reserve, compact attachment row, refine tablet rail |
| 2 (186 screenshots) | Material needed localized fallback; real app integrations were hard to find; model identity and activity detail needed clarity | Restore composer/overlay material, expose actual connected apps through existing menu, use existing provider icons, explicit summary semantics, measured editor height |
| 3 (186 screenshots) | Empty voice action had excess visual friction, short math could wrap awkwardly, source and ancillary UI needed calmer density | Neutral voice circle, stable command slots, protect short formula layout, lower visual weight of surrounding controls |
| 4 (186 screenshots, additional settings routes) | Popup gap and halo, narrow model list scrolled incorrectly, models & voice layout and agent-key dialog needed broader coverage | Refine popup and settings layout; scope picker scroll to the actual model list, remove unnecessary fieldset scroll layout; use correct scoped label markup under checkbox group |
| Release | Full five-size/two-theme matrix repeated, 18+ visual states, eight settings routes and their key interactions, targeted real-browser regressions and two screen recordings | No further visual changes inferred from screenshots alone; reproduce and fix observed functional regressions |

The narrow 320×568 model drawer regression uses 18 models and selects the last item without moving Done; desktop and handset selection also pass. The permissions regression opens the actual dialog, toggles a scope with keyboard, returns focus on Escape, and does not create a credential. Browser fixtures do not prove live provider/OAuth behavior or a physical Android IME. Native Android changes use the real Compose code and existing view-model semantics; a full Android build requires CI/SDK and real-device review is outstanding. Screen recordings preserve actual captured event timing; they are not a measured 60fps guarantee.

### Final keyboard and compatibility pass

A broader rerun against the original main's failing browser cases revealed that the mobile navigation's separate Escape hotkey was not restoring focus reliably. The workspace drawer now delegates Escape to the existing accessible Drawer owner; a portalled account submenu dismisses first, the drawer stays open, and the next Escape closes it and returns focus to the opener. Four actual desktop-browser mobile viewport tests (360/393px × light/dark) confirmed nested dismissals, close button, and focus return. Re-ran the five-size/two-theme matrix on this final behavior change. Chinese desktop and handset screenshots show long model names, mixed-script text, menu and model/settings layouts without document overflow.

CI also compiled the actual Android debug APK, passed the JVM suite, and compiled the instrumentation APK. The initial native parity failure was one old source-contract assertion requiring the previous nonanimated radius/1dp border/two-slot code, not an APK build failure; existing assertions now reflect the intentional localized material and stable action, while preserving remaining checks. A physical Android device and real providers still require acceptance on their own.

## Structural revision after the first visual review

The first pass retained too much of the old layout. The second pass intentionally brings the observed interaction structures into the real product rather than applying only material and typography changes.

| Visually studied work | Structural implementation |
|---|---|
| Flo Hoeller, Chat Input Tray | `ChatPage.tsx`, `chat-composer.css`, `composerMenus.module.css`: exposed contextual backing tray, raised glass editor, connected-app marks from genuine connectors, attached grouped command panel, real templates and attachment paths.
| Disarto, Max AI Chat Interface | `Sources.tsx`, `Transcript.tsx`, `chat-transcript.css`: inline real evidence previews, compact full-source entry and consistent post-answer actions.
| Agent screens / persistent agent widget | `Transcript.tsx`, `turnActivity.module.css`: live latest action, completed check timeline and bounded expandable history, no artificial progress.
| Notion Agents Sidebar | `workspace.tsx`, `workspace.module.css`: command dock and nested project disclosure, stable account and history routes.
| Segmented Control System | `SettingsShared.tsx`, `settings.module.css`: measured shared selected indicator rather than independent changing button fills.

The first revision capture compared ten identical production-build states at 1440×900 and 393×852 in both schemes (40 before, 40 after). The real desktop command menu was too tall and the mobile list required scrolling for common actions. The next pass reduced redundant descriptions and changed the phone command surface to a two-column group layout without shrinking 44px targets. The second capture at the same desktop/phone dimensions passed all four scenarios, with visible group structure and actual app/attachment routes. These captures use test-only API fixtures and are not claims about a live provider.

The next user review rejected the exhaustive three-column command surface as visually busy. The menu therefore prioritizes attachments and common creation/learning actions in equal cells, with a single disclosure for lower-frequency functionality, no duplicated apps/templates where the context rail is visible, and a restrained palette of semantic glyph accents. The updated structure preserves all existing command flows without forcing every action onto the initial surface.

A subsequent review identified the permanent prompt-template entry as disproportionately prominent. It is now part of the lower-frequency More tools disclosure; the backing rail carries only app context. Wide screens use two aligned zones: a compact attachment lane and a balanced common-action grid. Narrow screens stack the same groups, preserving meaningful action colors and touch targets. The 2px backing inset softens the previous heavier glass edge.

### Verified revised interaction

The final five-size × two-theme matrix captured 11 states per viewport from the compiled Web client, including the real connector selection dialog, composer, mode menu, attached file, project context, source preview, activity detail, navigation and settings. The Chinese 360px capture also exercised More tools, the actual template dialog, and the settings selection plate; the phone-focused run passed all five tests including narrow-screen command geometry and shared appearance. The original broad workspace run was on the pre-feedback structural candidate (136/144); seven affected cases were investigated and retested after their fixes, with one earlier inline-exploration/reset case still separate from this design work. The later 13-test focused run passed before the final menu feedback; the final layout retest passed the same relevant behaviors, except a narrow-group CSS specificity issue which was fixed and then retested on the exact final build (5/5). These are browser-fixture results, not live model/provider or physical Android verification.

## Official product-design principles — second review (2027-01-02)

Studied the public primary guidance below against the actual Socrates composer, menu, transcript, navigation and settings. These are published design principles, not an assertion that we know ChatGPT's private implementation. Material's JavaScript pages were available as official indexed guidance; Apple exposes Markdown equivalents for its HIG articles.

| Source | Design principle | Decision for Socrates |
|---|---|---|
| [Apple HIG: Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Menus](https://developer.apple.com/design/human-interface-guidelines/menus), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) | The user's purpose leads, familiar controls and consistent placement protect context, and secondary choices should not crowd the first surface. Equal controls need coherent optical sizes and sufficient activation area. | Keep the actual writing surface primary. Remove redundant entry points; use an equal modular grid only for equivalent commands; keep ordinary text/list/navigation alignment conventional. The secondary page preserves clear Back and stable focus. |
| [Apple HIG: Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [Motion](https://developer.apple.com/design/human-interface-guidelines/motion), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography) | Material distinguishes controls from content; brief feedback has a purpose; typography should remain readable as scale changes. | Preserve localized glass for the composer and transient control surface only; avoid glass behind ordinary prose. Prefer short anchored transitions and no decorative loops. 14px command labels, consistent 20px glyphs, 16px reading/input, CJK tested. |
| [OpenAI Apps SDK/Plugins UI guidelines](https://developers.openai.com/plugins/concepts/ui-guidelines), [Designing delightful frontends](https://developers.openai.com/blog/designing-delightful-frontends-with-gpt-5-4) | An AI interface should keep conversation central. Show a widget only when it improves a task, use system visual roles, avoid redundant copy and nested containers, and verify real responsive states. | No separate template affordance or redundant mode descriptions. Real citation previews, actual tool statuses, readable answer typography and original product tokens. No demo-only buttons. Keep the primary composer apparent in rich workflows. User-requested local glass and quiet icon accents are Socrates-specific refinements, not claims about identical ChatGPT styling. |
| [Material 3: Layout](https://m3.material.io/foundations/layout/layout-overview), [Spacing](https://m3.material.io/m3/pages/spacing), [Menu accessibility](https://m3.material.io/components/menus/accessibility), [Density](https://m3.material.io/foundations/layout/grids-spacing/density) | A consistent spacing structure adapts with available width; accessible touch targets should remain larger than glyphs, with truthful selection and logical focus. | Use a documented 4-unit spacing rhythm, optical icon-label alignment, 44px web/iOS touch targets and 48dp Android targets; keep command ordering and item identity stable. Verify actual keyboard/touch interaction. |
| [Microsoft Fluent 2: Design principles](https://fluent2.microsoft.design/design-principles), [Layout](https://fluent2.microsoft.design/layout), [Design tokens](https://fluent2.microsoft.design/design-tokens/), [Typography](https://fluent2.microsoft.design/typography) | Related elements need proximity, optical alignment and semantic spacing. A responsive modular grid expresses equal emphasis; ordinary reading and navigation need consistent edges. Semantic token aliases preserve theme and accessibility. | Use HeroUI as the sole shared styling authority; a symmetric grid is for equal tool choices, not for every screen. Main answer prose remains open and left-aligned. Navigation and settings are familiar lists, not tile dashboards. Maintain source semantics and visual focus. |

### Product-specific critique rubric

Before shipping an improvement, evaluate real task flows, not isolated mockups: begin and send a question, add a file, pick a mode/model, inspect an actual tool result/source, and return to the prior context. A successful design makes the next action evident, uses one obvious visual hierarchy, avoids needless duplicate entries and keeps the reader/editor stable. Compare light/dark and narrow/wide English and Chinese, keyboard focus, text resize, failure and loading. Center-align equivalent commands only; align prose, ordinary menus and form rows to a reading edge. Do not confuse symmetry with uniformly emphasizing every feature. The symmetric launcher-style experiment was explicitly rejected by the owner and withdrawn; it is not the current visual direction. Two conventional popover alternatives (compact single-column and compact two-column rows) were explored as real browser previews without committing either. Preserve the prior compact two-zone UI until the owner chooses a direction.

### Owner selection following the alternative preview

The owner approved B (paired horizontal rows) on desktop and A (classic single-column menu) on phone, with a shorter first page. The production change therefore keeps the glass editor and real app context, but uses a compact detached tool popover instead of filling the complete tray. The default phone surface is reduced to six meaningful commands; lower-frequency actions retain a discoverable More page, rather than forcing every capability into view. The vertically centered launcher experiment remains rejected.

The official research review also identified objective UX defects beyond layout: the display preview rendered a dotted grid even while disabled, and active custom providers had lost direct Edit/Delete management. These use existing state and controls rather than an appearance-only redesign.

**Owner follow-up, 2027-01-02:** remove the protruding context rail and all default study starters. The Flo reference remains useful for interaction continuity, but the product is now a single glass composer; apps move to More. No permanent suggestion chips or mode-specific example buttons.

## Owner review: composer only
The non-composer experiments (conversation, tools/activity display, sidebar, settings, global typography and other pages) were withdrawn at the owner’s direction. They are historical research, not shipped design. The approved composer remains. No production deployment.

## Owner-specified follow-up references (2027-01-02)

The supplied still images were actually opened at this milestone, independently of the prior video observations:
- [Known Chat Input](https://saved.design/works/tobiaswhetton-known-ai-chat): charcoal background, separate plus circle, compact translucent pill and small round trailing arrow. Use the relative scale and quiet material; Socrates retains its own integrated action row and actual model control. Prior video frames already document plus→close and bottom continuity.
- [Swappable Prompt Tools](https://saved.design/works/flohoeller-ai-lead-generation-interface): recognizable tool names/marks in softly tinted small labels aligned with input text; a subdued approval action beneath. Apply to real selected context rather than implementing a fragile rich text editor or copying the sample prompt.
- [AI Agent App Screens](https://saved.design/works/flohoeller-ai-agent-app-screens): three different screens have a common soft monochrome foundation and one dominant bottom CTA. The central connection sheet uses a small brand mark cluster and short step group. Only the actual connected-app selection of Socrates is affected, not the sample trial or subscription content.
- [Pull to Unsend](https://saved.design/works/cmd-shiftbusra-pull-to-unsend): the actual still depicts a soft blue outgoing bubble blending toward a pale capsule above a keyboard and a visible release cue. Adapt the interaction as safe pull-to-edit from the existing edit action (not the original destructive semantics); a still alone does not establish the original easing curve.
- [Menu to Arrow Icon](https://saved.design/works/iconists-menu-to-arrow-icon): actual still shows two horizontal black strokes in a subtle circular left control, balanced by an identically sized voice control on the right. No exact curve or transition inferred from the still; implement state-driven independent geometry.
- [Codex Icon Loops](https://saved.design/works/iconists-codex-icon-loops): actual cover shows five high-contrast coherent outline icons, including picture, open book, globe and text. Use semantic animation only for actual active states; no replication of copyrighted source image or asset. [Iconists licensing](https://iconists.co/license) restricts redistribution/extraction; no unverified proprietary source assets enter the public repository. Existing project glyphs and original CSS/SVG motion are reused instead.

## Mobile reference review and runtime continuity (2027-01-02)

Five owner-supplied 920×2048 screenshots were reviewed directly: Web dark-mode attachment menu, Android navigation, active tool activity, a prose/diagram answer and a formula/table/graph answer. The approximately 393px-scale view shows 16–20px outer gutters, quiet neutral surfaces, readable approximately 16px body text, restrained selected fills and semantic tool glyphs. It is the clear separation of the content canvas and controls that matters. Exact display density and animation cannot be inferred from static screenshots.

The current approved Web composer retains its shorter six-command phone menu and 56px/96px idle/editing geometry, rather than copying the taller example or reintroducing redundant suggestions. Real browser captures confirmed this geometry and the existing glass material in dark mode. Android already uses 16dp composer gutters, a 56dp idle capsule with 28dp radius and 48dp touch targets; keep them. Do not reinterpret these references as authorization to revive withdrawn page-wide redesigns.

Runtime continuity is part of the visual standard: a transient size change must not move an earlier message action under the pointer; closing a navigation drawer must not be intercepted by a toolbar tooltip; adding a contiguous tool event must not restart an already expanded group. Search activity counts describe actual operations, not an assumed number of unique websites. These are functional interaction repairs, not new visual surfaces.
