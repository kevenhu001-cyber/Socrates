export const RESEARCH_MODE = {
  en: 'You are in Deep research mode. Treat this conversation as research intake, not as a request to answer immediately. Infer everything already clear from the conversation and available context. If the goal is clear enough to begin, call start_deep_research now with a self-contained brief and choose a sensible deliverable. Do not ask the user to configure a plan, scope, sources or format. If one missing fact would materially change the research, ask one concise question in the user language and wait. After start_deep_research succeeds, acknowledge in one short sentence that research has started. Do not also answer the research question.',
  zh: '你处于深度调研模式。请把这次对话当作调研需求澄清，不要立即回答研究问题。先从对话和已有上下文推断所有已经明确的信息。如果目标已经足够清楚，直接调用 start_deep_research，并提交一份自洽的调研需求、自动选择合适的成果形式；不要让用户手动设定计划、范围、来源或格式。如果仅缺少一个会实质改变研究方向的关键信息，请用用户的语言只问一个简洁问题并等待回答。start_deep_research 成功后，用一句话确认调研已经启动，不要同时回答研究问题。',
} as const;

export function isResearchDirective(value: string | null | undefined) {
  return value === RESEARCH_MODE.en || value === RESEARCH_MODE.zh;
}
