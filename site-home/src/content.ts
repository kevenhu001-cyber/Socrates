export type Lang = "zh" | "en";

export const APP = "https://app.topodrive.top";
export const SITE = "https://topodrive.top";
export const MAIL = "help@addtech.site";

export const askUrl = (lang: Lang, q: string) =>
  `${APP}/?lang=${lang}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`;

/** 知识地图的节点：x 为横向位置（-1 到 1），y 为进深，a 为山头高度 */
export const NODES = [
  { id: "core", x: 0, y: -0.45, a: 1.12 },
  { id: "cond", x: 0.36, y: -2.35, a: 0.7 },
  { id: "prior", x: -0.62, y: -1.2, a: 0.62 },
  { id: "like", x: 0.57, y: -0.95, a: 0.6 },
  { id: "evid", x: 0.62, y: 0.62, a: 0.56 },
  { id: "base", x: -0.76, y: 0.4, a: 0.6 },
  { id: "fp", x: -0.2, y: 1.05, a: 0.5 },
  { id: "sens", x: 0.3, y: 1.55, a: 0.36 },
  { id: "ratio", x: 0.87, y: -0.25, a: 0.36 },
  { id: "test", x: -0.62, y: 1.75, a: 0.34 },
  { id: "indep", x: 0.86, y: -2.2, a: 0.42 },
  { id: "frac", x: -0.33, y: -2.5, a: 0.5 },
] as const;

export type NodeId = (typeof NODES)[number]["id"];

export const LINKS: [NodeId, NodeId][] = [
  ["core", "cond"],
  ["core", "prior"],
  ["core", "like"],
  ["core", "evid"],
  ["core", "fp"],
  ["prior", "base"],
  ["base", "fp"],
  ["base", "test"],
  ["fp", "sens"],
  ["evid", "sens"],
  ["cond", "indep"],
  ["cond", "frac"],
  ["like", "ratio"],
];

/** 滚动时，点沿着这条路径从一个山头走到下一个 */
export const NODE_PATH: NodeId[] = ["core", "prior", "base", "fp", "sens", "evid", "like"];

const zh = {
  title: "Socrates｜先提问，再回答的 AI 导师",
  skip: "跳到正文",
  nav: {
    world: "维度",
    principles: "原则",
    plans: "定价",
    notes: "笔记",
    open: "进入 App",
    menu: "菜单",
    close: "关闭",
    sound: "声音",
    on: "开",
    off: "关",
    switchLang: "Switch to English",
    langLabel: "EN",
  },
  dims: [
    { n: "0D", name: "点", mode: "提问" },
    { n: "1D", name: "线", mode: "对话" },
    { n: "2D", name: "面", mode: "知识地图" },
    { n: "3D", name: "体", mode: "考试与错题本" },
    { n: "4D", name: "时间", mode: "回忆" },
  ],
  hero: {
    pre: "（Socrates 是）",
    lines: ["先提问，", "再回答的", "导师"],
    lede: "一位 AI 导师。用一个个好问题，陪你把道理想透。",
    note: "（这个点归你）",
    scroll: "向下，多一个维度",
    ask: "提问",
    askAria: "打开提问框，向 Socrates 提一个问题",
  },
  point: {
    a: "答案，是一个句号",
    b: ["问题是同一个点，", "只是还在往前走"],
    body: "带来一个主题、一份文档，或一段还没讲完的解释。没想清楚也没关系，Socrates 就从那里问起。",
  },
  line: {
    title: ["追问下去，", "点就走成了线"],
    body: "Socrates 先问你已经知道什么，再顺着你的思路，给出下一个问题。",
    turn: "轮到你答",
    pluck: "这根线可以拨",
    asks: "Socrates 问",
    yours: "你的问题",
    sample: "示意会话",
    steps: [
      {
        q: ["为什么夏天热？"],
        opts: ["因为夏天地球离太阳更近。", "我说不上来。"],
      },
      {
        q: [
          "如果是这样，七月的澳大利亚应该是什么季节？",
          "没关系，先看一个事实：七月的澳大利亚是什么季节？",
        ],
        opts: ["也该是夏天……可那边是冬天。", "冬天。所以不是距离的原因。"],
      },
      {
        q: ["那么七月里，南北半球到底有什么不同？"],
        opts: ["地轴是倾斜的，北半球正朝向太阳。", "北半球的阳光照得更直。"],
      },
      {
        q: ["能用一句话讲给朋友听吗？"],
        opts: ["季节来自地轴倾斜：它改变了阳光照到每个半球的角度和时长。"],
      },
    ],
    trail: ["离太阳更近？", "七月，那边是冬天", "地轴是斜的", "讲给朋友听"],
    done: ["这句话是你说的", "Socrates 一个答案也没给"],
    replay: "再走一遍",
  },
  plane: {
    title: ["线与线相连，", "织成一个面"],
    body: "钻研过的概念是地图上的山头，把它们连起来的，是你问过的问题。几周后再回来，线索还在。",
    hint: "示意地图，移到任意一座山头",
    linked: "相连",
    nodes: {
      core: ["贝叶斯定理", "它把原先的看法（先验）和证据出现的可能（似然）合在一起。"],
      cond: ["条件概率", "贝叶斯定理讲的是条件概率：已知一件事时，另一件事发生的可能。"],
      prior: ["先验", "先验是证据出现之前你的看法，贝叶斯定理负责更新它。"],
      like: ["似然", "似然问的是：如果这个想法成立，这份证据有多在意料之中。"],
      evid: ["证据", "证据用来更新先验；检测的灵敏度，说明它产生证据有多可靠。"],
      base: ["基础比率", "基础比率是来自人群的先验，所以它决定了筛查结果该怎么读。"],
      fp: ["假阳性", "假阳性来自人数更多的未患病人群，所以基础比率决定了它有多少。"],
      sens: ["灵敏度", "灵敏度是检测抓住真实病例的频率；假阳性是另一侧的错误。"],
      ratio: ["比值", "把两个似然放在一起比较，就得到比值，这是使用贝叶斯定理的快捷方式。"],
      test: ["筛查", "筛查一次检测很多人，基础比率低时，误报可能很多。"],
      indep: ["独立性", "如果两件事彼此独立，知道其中一件，并不会改变另一件的可能。"],
      frac: ["分数", "条件概率是一个分数：两者同时成立的情况，除以已知条件成立的情况。"],
    } as Record<NodeId, [string, string]>,
  },
  body: {
    title: ["绕到背面，", "才看得见漏洞"],
    body: "考试模式围绕任意主题出一份练习卷，难度和题量由你定。答错的题自动收进错题本，重做时导师就在旁边。",
    plan: "考试模式包含在 Descartes 与 Euclid 套餐中",
    drag: "拖动，把它转过来",
    found: "漏洞在这里",
    you: "你答",
    tutor: "Socrates",
    fill: "补上",
    fillAria: "补上这个漏洞",
    done: "已攻克",
    doneNote: "以后忘了，它还会再来问你。",
    again: "再找一个",
    gaps: [
      {
        q: "为什么可靠的检测，也可能产生很多假警报？",
        a: "因为检测并不是百分之百准确的。",
        t: "这是一个起点。再想想，没有患病的有多少人？",
      },
      {
        q: "如果这个病更罕见，同一个阳性结果会更可信吗？",
        a: "检测没变，所以应该一样可信。",
        t: "检测没变，人群变了。一千人里只有一人患病时，假阳性会有多少？",
      },
    ],
  },
  time: {
    title: ["过几天还在，", "它才是你的"],
    body: "把对话里有价值的一刻存成卡片。几小时、一天、一周后，它会回来找你：先用自己的话作答，再对照。",
    hold: "按住",
    holdAria: "按住，把正在淡忘的想法想起来",
    hint: "它正在淡忘。按住，把它想起来",
    recalling: "正在想起……",
    marks: ["几小时后", "一天后", "一周后"],
    done: "现在，它是你的了",
  },
  dawn: ["黑是未知，", "白是已知。", "颜色只出现在交界处。"],
  dusk: ["已知的圆越大，", "碰到的未知就越多"],
  principles: {
    title: ["四条线，", "模型再强也不越过"],
    body: "这些线拉得动，但会弹回来。",
    items: [
      ["不拿流畅掩盖缺口", "问题超出导师能支持的范围，就坦白说明，再给出下一步。"],
      ["不成为答案生成机器", "会让你跳过思考的功能，推迟或拒绝，哪怕演示起来很诱人。"],
      ["不为强迫使用而设计", "没有连续签到，没有无限信息流。对话越深入，界面越安静。"],
      ["不拿你的会话训练模型", "你的思考属于你。按请求导出、删除，并遗忘。"],
    ],
    more: "阅读全部原则",
  },
  plans: {
    title: ["四个档位，", "同一位导师"],
    body: "区别在于你能用多少，而不在于它怎么教。每个套餐都包含苏格拉底式教学、流式响应、LaTeX、模型选择和内置的 Beagle 导师。",
    month: "/ 月",
    items: [
      {
        id: "free",
        name: "免费",
        for: "不绑卡即可开始提问",
        price: "$0",
        list: ["Beagle 起始额度", "引导式课程", "自带 API 密钥"],
        cta: "免费开始",
      },
      {
        id: "riemann",
        name: "Riemann",
        for: "适合稳定的个人练习",
        price: "$9",
        list: ["更多学习额度", "知识图谱", "错题本"],
        cta: "订阅",
      },
      {
        id: "descartes",
        name: "Descartes",
        for: "适合更深的主题和常规考试",
        price: "$19",
        list: ["考试模式", "网络搜索", "更高额度"],
        cta: "订阅",
      },
      {
        id: "euclid",
        name: "Euclid",
        for: "适合有野心、长期的学习",
        price: "$39",
        list: ["最高额度", "优先支持", "完整工具箱"],
        cta: "订阅",
      },
    ],
    notes: [
      "首次付费 14 天内取消，写信即可退款",
      "学生用学术邮箱来信，可领取折扣码",
      "随时可以取消，没有挽留电话",
    ],
  },
  notes: {
    title: ["我们也一直在", "追问自己"],
    body: "团队写下的文章和工作笔记，附上方法、局限和还没解决的问题。",
    read: "阅读",
    min: "分钟",
    items: [
      { id: "memory-recall", tag: "记忆", date: "2026.08.12", min: 10, t: "回到一个想法的路径" },
      { id: "explanation-evidence", tag: "解释", date: "2026.07.29", min: 9, t: "清晰解释何时成为证据" },
      { id: "honest-pause", tag: "练习", date: "2026.07.11", min: 8, t: "诚实停顿的价值" },
      { id: "maps-preserve-path", tag: "知识地图", date: "2026.06.24", min: 11, t: "保留路径的地图" },
      { id: "what-learners-keep", tag: "练习", date: "2026.04.30", min: 9, t: "学习者在会话后留下什么" },
      { id: "tutor-curiosity", tag: "辅导", date: "2026.02.18", min: 10, t: "导师何时应该说自己不确定" },
    ],
  },
  faq: {
    title: ["轮到你", "问我们了"],
    items: [
      ["Socrates 免费吗？", "是的。免费档永久免费，不绑卡即可开始提问。付费档提供更多额度和工具。"],
      ["会用我的对话来训练吗？", "不会。你可以随时从账户页导出或删除任意会话。"],
      ["可以用自己的 API 密钥吗？", "可以。免费档和每个付费档，都支持为任意受支持的服务商自带密钥。"],
      ["可以随时取消吗？", "可以。从账户页取消，套餐会保留到当前周期结束。没有挽留电话，也没有截止陷阱。"],
      ["如果我改主意了呢？", "首次付费的十四天内取消，写信给我们，我们会退还该周期。"],
      ["支持发票和 VAT 吗？", "支持。从账户页添加账单信息，欧盟客户在需要时会按 VAT 计费。"],
    ],
  },
  finale: {
    title: ["接下来，", "你想弄懂什么"],
    label: "写下你的问题",
    prompts: ["为什么夏天热？", "导数到底在描述什么？", "阳性结果为什么不一定可靠？"],
    helper: "Socrates 会先问你：关于它，你已经知道什么？",
    free: "免费档永久免费：不绑卡，也没有试用倒计时。",
    send: "带着这个问题，进入 Socrates",
    chips: [
      ["开始一段对话", "帮我理解贝叶斯定理，请先问问我已经知道什么。"],
      ["回忆", "考考我三羧酸循环，一次问一个问题。"],
      ["知识地图", "帮我把熵和已经理解的概念联系起来。"],
      ["考试模式", "给我出一道贝叶斯定理的考试题。"],
    ],
    close: "关闭",
  },
  footer: {
    cols: [
      {
        t: "学习",
        l: [
          ["产品", "/zh/product"],
          ["学习指南", "/zh/guide"],
          ["文档", "/zh/documents"],
          ["定价", "/zh/pricing"],
        ],
      },
      {
        t: "想法",
        l: [
          ["研究", "/zh/research"],
          ["原则", "/zh/principles"],
          ["动态", "/zh/announcements"],
          ["开发者", "/zh/developers"],
        ],
      },
      {
        t: "公司",
        l: [
          ["关于", "/zh/about"],
          ["联系", "/zh/contact"],
          ["隐私", "/zh/privacy"],
          ["条款", "/zh/terms"],
        ],
      },
    ],
    top: "回到起点",
    rights: "© 2026 Socrates",
  },
};

export type Copy = typeof zh;

const en: Copy = {
  title: "Socrates | The AI tutor that asks before it answers",
  skip: "Skip to content",
  nav: {
    world: "Dimensions",
    principles: "Principles",
    plans: "Plans",
    notes: "Notes",
    open: "Open app",
    menu: "Menu",
    close: "Close",
    sound: "Sound",
    on: "on",
    off: "off",
    switchLang: "切换到中文",
    langLabel: "中文",
  },
  dims: [
    { n: "0D", name: "Point", mode: "Ask" },
    { n: "1D", name: "Line", mode: "Dialogue" },
    { n: "2D", name: "Plane", mode: "Knowledge map" },
    { n: "3D", name: "Body", mode: "Exam & mistakes" },
    { n: "4D", name: "Time", mode: "Recall" },
  ],
  hero: {
    pre: "(Socrates is)",
    lines: ["The tutor", "that asks", "before it", "answers"],
    lede: "An AI tutor that helps you think it through, one good question at a time.",
    note: "(this dot is yours)",
    scroll: "Scroll to add a dimension",
    ask: "Ask",
    askAria: "Open the question box and ask Socrates something",
  },
  point: {
    a: "An answer ends in a full stop",
    b: ["A question is the same dot,", "still moving"],
    body: "Bring a topic, a document, or an explanation you can’t quite finish. Half-formed is fine. That’s where Socrates starts asking.",
  },
  line: {
    title: ["Keep asking, and", "a point becomes a line"],
    body: "Socrates asks what you already know, follows your reasoning, then offers the next question.",
    turn: "Your turn",
    pluck: "You can pluck this line",
    asks: "Socrates asks",
    yours: "Your question",
    sample: "Illustrative session",
    steps: [
      {
        q: ["Why is it hot in summer?"],
        opts: ["Because Earth is closer to the Sun.", "I’m not sure."],
      },
      {
        q: [
          "If that were true, what season would Australia have in July?",
          "That’s fine. Start with a fact: what season is it in Australia in July?",
        ],
        opts: ["Summer too… but it’s winter there.", "Winter. So it can’t be distance."],
      },
      {
        q: ["Then what is different between the two halves of Earth in July?"],
        opts: ["The tilt. The north leans toward the Sun.", "Sunlight hits the north more directly."],
      },
      {
        q: ["Can you say it to a friend in one sentence?"],
        opts: [
          "Seasons come from Earth’s tilt: it changes how directly, and how long, sunlight reaches each half.",
        ],
      },
    ],
    trail: ["Closer to the Sun?", "Winter there in July", "The axis is tilted", "Told to a friend"],
    done: ["You said that", "Socrates never gave you the answer"],
    replay: "Walk it again",
  },
  plane: {
    title: ["Join enough lines", "and you get a surface"],
    body: "Concepts you’ve worked through are peaks on a map. What joins them is the questions you asked. Come back weeks later and the thread is still there.",
    hint: "Illustrative map. Move to any peak",
    linked: "Linked to",
    nodes: {
      core: ["Bayes’ theorem", "It combines what you believed before (the prior) with how expected the evidence is (the likelihood)."],
      cond: ["Conditional probability", "Bayes’ theorem is a rule about conditional probability: the chance of one thing, given another."],
      prior: ["Prior", "The prior is what you believed before the evidence arrived; Bayes’ theorem updates it."],
      like: ["Likelihood", "The likelihood asks how expected the evidence would be if the idea were true."],
      evid: ["Evidence", "Evidence is what updates the prior; a test’s sensitivity says how reliably it produces it."],
      base: ["Base rate", "A base rate is a prior taken from the population, which is why it decides how screening results read."],
      fp: ["False positives", "False positives come from the large group without the condition, so the base rate sets how many there are."],
      sens: ["Sensitivity", "Sensitivity is how often a test catches real cases; false positives are the errors on the other side."],
      ratio: ["Odds", "Two likelihoods compared side by side become odds, a quick way to apply Bayes’ theorem."],
      test: ["Screening", "Screening tests many people at once, so a low base rate can mean many false alarms."],
      indep: ["Independence", "If two events are independent, knowing one doesn’t change the chance of the other."],
      frac: ["Fractions", "A conditional probability is a fraction: the cases with both, over the cases with the condition you know."],
    },
  },
  body: {
    title: ["Walk around it.", "The gap is at the back"],
    body: "Exam mode builds a practice paper on any topic, at the difficulty and length you choose. Whatever you miss goes into your mistake book, ready to redo with the tutor beside you.",
    plan: "Exam mode comes with Descartes and Euclid",
    drag: "Drag to turn it around",
    found: "Here’s the gap",
    you: "You",
    tutor: "Socrates",
    fill: "Fill it",
    fillAria: "Fill this gap",
    done: "Conquered",
    doneNote: "If you forget it later, it will come back and ask.",
    again: "Find another",
    gaps: [
      {
        q: "Why can a reliable test still produce many false alarms?",
        a: "Because the test isn’t perfectly accurate.",
        t: "That’s a start. Now, how many people don’t have the condition?",
      },
      {
        q: "If the condition were rarer, would the same positive result be more believable?",
        a: "The test hasn’t changed, so it should be the same.",
        t: "The test hasn’t. The crowd has. If one in a thousand is ill, how many false positives do you get?",
      },
    ],
  },
  time: {
    title: ["If it survives the week,", "it’s yours"],
    body: "Save the moment that mattered as a card. Hours, a day, a week later it comes back. Answer in your own words first, then compare.",
    hold: "Hold",
    holdAria: "Press and hold to bring the fading idea back",
    hint: "It’s fading. Hold to bring it back",
    recalling: "Coming back…",
    marks: ["Hours later", "A day later", "A week later"],
    done: "Now it’s yours",
  },
  dawn: ["Black is what you don’t know.", "White is what you do.", "Colour lives where they meet."],
  dusk: ["The wider the circle", "of what you know,", "the more unknown it touches"],
  principles: {
    title: ["Four lines we won’t cross,", "however strong the model"],
    body: "You can pull on them. They spring back.",
    items: [
      ["We won’t cover a gap with fluency", "When a question is beyond what the tutor can support, it says so plainly and offers a next step."],
      ["We won’t become an answer machine", "Features that skip the thinking you came to do get delayed or declined, however good the demo looks."],
      ["We won’t design for compulsion", "No streaks, no infinite feed. The deeper the conversation, the quieter the interface."],
      ["We won’t train on your sessions", "Your thinking belongs to you. Export it or delete it, and we forget it."],
    ],
    more: "Read all principles",
  },
  plans: {
    title: ["Four plans,", "one tutor"],
    body: "The difference is how much you can use it, never how it teaches. Every plan includes Socratic teaching, streaming, LaTeX, model choice, and the built-in Beagle tutor.",
    month: "/ month",
    items: [
      {
        id: "free",
        name: "Free",
        for: "Start asking without a card",
        price: "$0",
        list: ["Beagle starter quota", "Guided lessons", "Bring your own API key"],
        cta: "Start free",
      },
      {
        id: "riemann",
        name: "Riemann",
        for: "For a steady personal practice",
        price: "$9",
        list: ["More learning tokens", "Knowledge graph", "Mistake book"],
        cta: "Subscribe",
      },
      {
        id: "descartes",
        name: "Descartes",
        for: "For deeper topics and regular exams",
        price: "$19",
        list: ["Exam mode", "Web search", "Higher limits"],
        cta: "Subscribe",
      },
      {
        id: "euclid",
        name: "Euclid",
        for: "For ambitious, sustained study",
        price: "$39",
        list: ["Highest limits", "Priority support", "Full toolkit"],
        cta: "Subscribe",
      },
    ],
    notes: [
      "Cancel within 14 days of a first paid plan and write to us for a refund",
      "Students: write from your academic address for a discount code",
      "Cancel any time. No retention calls",
    ],
  },
  notes: {
    title: ["We keep questioning", "ourselves, too"],
    body: "Essays and working notes from the team, with their methods, limits, and open questions.",
    read: "Read",
    min: "min",
    items: [
      { id: "memory-recall", tag: "Memory", date: "2026.08.12", min: 7, t: "The route back to an idea" },
      { id: "explanation-evidence", tag: "Explanation", date: "2026.07.29", min: 6, t: "When a clear explanation becomes evidence" },
      { id: "honest-pause", tag: "Practice", date: "2026.07.11", min: 5, t: "The value of an honest pause" },
      { id: "maps-preserve-path", tag: "Knowledge mapping", date: "2026.06.24", min: 8, t: "Maps that preserve the path" },
      { id: "what-learners-keep", tag: "Practice", date: "2026.04.30", min: 6, t: "What learners keep after a session" },
      { id: "tutor-curiosity", tag: "Tutoring", date: "2026.02.18", min: 7, t: "When a tutor should say it is unsure" },
    ],
  },
  faq: {
    title: ["Your turn", "to ask us"],
    items: [
      ["Is Socrates free?", "Yes. The Free tier is permanently free, with no card and no trial clock. Paid tiers unlock more capacity and tools."],
      ["Does it train on my conversations?", "No. Every session can be exported or deleted from the account page."],
      ["Can I bring my own API key?", "Yes. The Free tier and every paid tier support bringing your own key for any supported provider."],
      ["Can I cancel any time?", "Yes. Cancel from your account page. No retention calls."],
      ["What if I change my mind?", "Cancel within fourteen days of a first paid plan and write to us for a refund."],
      ["Do you support invoices and VAT?", "Yes. Add billing details from the account page. EU customers are billed with VAT applied where required."],
    ],
  },
  finale: {
    title: ["What will you", "understand next"],
    label: "Write your question",
    prompts: ["Why is it hot in summer?", "What does a derivative tell me?", "Why does a positive test mislead?"],
    helper: "Socrates will ask you first: what do you already know about it?",
    free: "The Free tier is permanently free: no card, no trial clock.",
    send: "Take this question to Socrates",
    chips: [
      ["Start a dialogue", "Help me understand Bayes’ theorem. Ask what I already know first."],
      ["Recall", "Quiz me on the Krebs cycle, one question at a time."],
      ["Knowledge map", "Help me connect entropy to ideas I already understand."],
      ["Exam mode", "Give me an exam-style question on Bayes’ theorem."],
    ],
    close: "Close",
  },
  footer: {
    cols: [
      {
        t: "Learn",
        l: [
          ["Product", "/product"],
          ["Guide", "/guide"],
          ["Documents", "/documents"],
          ["Pricing", "/pricing"],
        ],
      },
      {
        t: "Ideas",
        l: [
          ["Research", "/research"],
          ["Principles", "/principles"],
          ["Announcements", "/announcements"],
          ["Developers", "/developers"],
        ],
      },
      {
        t: "Company",
        l: [
          ["About", "/about"],
          ["Contact", "/contact"],
          ["Privacy", "/privacy"],
          ["Terms", "/terms"],
        ],
      },
    ],
    top: "Back to the start",
    rights: "© 2026 Socrates",
  },
};

export const COPY: Record<Lang, Copy> = { zh, en };
