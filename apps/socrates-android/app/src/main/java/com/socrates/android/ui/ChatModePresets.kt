package com.socrates.android.ui

/** Client-side turn instructions mirrored from frontend-next chat mode presets. */
internal data class ChatModePreset(
    val id: String,
    val label: String,
    val hint: String,
    val example: String,
    val instruction: String,
    val icon: ReferenceGlyph,
    val ephemeral: Boolean = true,
)

internal object ChatModePresets {
    const val instructionPrefix = "[User custom instructions]"

    val research = ChatModePreset(
        id = "research",
        label = "深度调研",
        hint = "获取详细报告",
        example = "比较三种家庭储能方案的成本与使用寿命",
        instruction = "你处于深度调研模式。请把这次对话当作调研需求澄清，不要立即回答研究问题。先从对话和已有上下文推断所有已经明确的信息。如果目标已经足够清楚，直接调用 start_deep_research，并提交一份自洽的调研需求、自动选择合适的成果形式；不要让用户手动设定计划、范围、来源或格式。如果仅缺少一个会实质改变研究方向的关键信息，请用用户的语言只问一个简洁问题并等待回答。start_deep_research 成功后，用一句话确认调研已经启动，不要同时回答研究问题。",
        icon = ReferenceGlyph.Globe,
        ephemeral = false,
    )
    val write = ChatModePreset(
        id = "write",
        label = "写作",
        hint = "撰写或编辑内容",
        example = "写一封邀请同事参加读书会的简短邮件",
        instruction = "请以结构清晰的标题写成一篇完整润色的文档，散文优先，不要把所有内容都拆成列表。",
        icon = ReferenceGlyph.Compose,
    )
    val explore = ChatModePreset(
        id = "explore",
        label = "探索",
        hint = "广泛梳理主题",
        example = "从不同角度探讨自由意志是否存在",
        instruction = "先广度探索这个主题：梳理主要流派、关键概念与未决问题，再深入最重要的线索，并指出仍不确定的部分。",
        icon = ReferenceGlyph.Search,
    )
    val analyze = ChatModePreset(
        id = "analyze",
        label = "分析",
        hint = "逐步拆解问题",
        example = "分析一家咖啡店每天卖多少杯才能收支平衡",
        instruction = "分步骤分析：先列已知条件，把问题拆解，逐项明确推理，最后给出结论与验证方法。",
        icon = ReferenceGlyph.Document,
    )
    val study = ChatModePreset(
        id = "study",
        label = "学习提纲",
        hint = "结构化学习主题",
        example = "为零基础学习概率论安排一周学习计划",
        instruction = "整理成学习提纲：前置知识优先，概念按依赖顺序排列，列出关键公式/定义，每节配一道练习题。",
        icon = ReferenceGlyph.Learning,
    )
    val image = ChatModePreset(
        id = "image",
        label = "生成图像",
        hint = "可视化呈现内容",
        example = "画一幅清晨海边灯塔的水彩画",
        instruction = "你处于图像生成模式。用户会提交图像需求，在用户提交前不要生成任何内容。每次收到需求时，使用当前环境可用的图像生成工具或已连接应用，保留用户要求的主题、风格、构图、语言与约束。提交后轮询对应的任务结果，最多检查 8 次；仍在运行则告知超时并建议重试。绝不要声称成功或编造图片链接——完成后用 Markdown 图片语法逐个展示生成的图片，再简要确认。如果没有可用的图像工具，用一句话说明，并建议在插件页连接图像应用。",
        icon = ReferenceGlyph.Image,
    )
    val site = ChatModePreset(
        id = "site",
        label = "创建站点",
        hint = "创建前端网页作品",
        example = "创建一个简洁的摄影作品集首页",
        instruction = "你处于站点创建模式。用户会描述想搭建的页面或小型网站。把需求构建为一个完整自包含的 HTML 文档：<style> 内联在 <head> 中，不使用 JavaScript、远程脚本、字体、图片、表单或凭据；保持简洁、响应式，并在明暗浏览器默认下都可读（声明 color-scheme）。文案使用用户的语言。需求足够明确时，调用 create_site 并给出简短标题和完整 HTML 源码；除非用户要求分享或发布，否则私密保存。若缺少关键信息，提出一个聚焦的问题。没有工具结果绝不声称成功；返回 URL 时以 Markdown 链接分享，否则告知站点已创建。调用失败时说明创建失败。",
        icon = ReferenceGlyph.Code,
        ephemeral = false,
    )

    val all = listOf(image, research, site, write, analyze, explore, study)
    val homeStarters = listOf(research, write, image)

    fun forDirective(directive: String?): ChatModePreset? =
        all.firstOrNull { it.instruction == directive }

    fun systemPrompt(directive: String?): String? =
        directive?.takeIf(String::isNotBlank)?.let { "$instructionPrefix\n$it" }
}
