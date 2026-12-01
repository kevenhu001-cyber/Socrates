import { scrollContainer } from '../chat/turn/scroll.js';
import { t } from '../i18n/index.ts';
import { renderDiagnostic } from '../react/tutor/diagnosticHost.tsx';
import type { DiagnosticInsight } from '@socrates/ui/study';

function resultsNotice(isZh: boolean) {
  return isZh
    ? '<strong>重要提示：</strong>冷启动测试仅用于探测您的知识边界基线——<strong>无论答题结果如何</strong>（"有一定基础"或"待探索"），系统都会<strong>从最本质、最基础的核心定义开始</strong>讲解。诊断结果只用来决定讲解的<strong>详细程度</strong>：掌握较好的维度讲得更简略、例子更少；尚未接触的维度讲得更详细、例子更多、铺垫更充分。'
    : '<strong>Important:</strong> The cold-start test only establishes a baseline of your knowledge boundary. <strong>Regardless of how you answered</strong> ("some familiarity" or "to explore"), the system will always begin each topic <strong>from the most essential, foundational core definition</strong>. The diagnostic result is used <strong>only</strong> to modulate the depth of the explanation: topics you know better are taught more concisely with fewer examples; topics you have not seen are taught in greater detail with more examples and scaffolding.';
}

/* The results screen is a React view; `data-diag-command="proceed"` keeps the
   delegated handler in `tutor/diagnosticFlow.js` working unchanged. */
function tr(key: string, fallback: string): string {
  const value = t(key);
  return value && value !== key ? value : fallback;
}

export function renderDiagResultsScreen(
  state: { kbNodes: { name: string; status: string }[] },
  isZh: boolean,
  insight?: DiagnosticInsight,
) {
  const summary = { internalized: 0, fuzzy: 0, blank: 0 };
  state.kbNodes.forEach(function (node) {
    const status = node.status === 'fuzzy' ? 'fuzzy' : 'blank';
    summary[status] = (summary[status] || 0) + 1;
  });

  renderDiagnostic({
    kind: 'results',
    title: isZh ? '测试结果解读' : 'Diagnostic Results Interpretation',
    noticeHtml: resultsNotice(isZh),
    nodes: state.kbNodes.map(function (node) {
      return { name: node.name, status: node.status === 'fuzzy' ? 'fuzzy' : 'blank' };
    }),
    summary: isZh
      ? '基线评估：' + summary.fuzzy + ' 个维度有一定基础，' + summary.blank + ' 个维度待探索'
      : 'Baseline: ' +
        summary.fuzzy +
        ' dimension(s) with some familiarity, ' +
        summary.blank +
        ' dimension(s) to explore',
    continueLabel: isZh ? '开始系统学习' : 'Start Systematic Learning',
    statusLabels: {
      fuzzy: isZh ? '有一定基础' : 'Some familiarity',
      blank: isZh ? '未知/空白' : 'Unknown/Blank',
    },
    copy: {
      coverage: tr('diag.coverage', 'Coverage'),
      coverageOf: tr('diag.coverageOf', '{n} of {total} with some familiarity'),
      gaps: tr('diag.gaps', 'Gaps, weakest first'),
      next: tr('diag.nextStep', 'Suggested next step'),
      startsWith: tr('diag.startsWith', 'Learning starts from the core definition of “{name}”.'),
      focus: tr('diag.focus', 'Give extra time to: {names}.'),
      allFamiliar: tr('diag.allFamiliar', 'Every dimension has some footing; keep the pace brisk.'),
      rankLabel: tr('diag.rank', '#{n}'),
      separator: isZh ? '、' : ', ',
      analyzing: tr('diag.analyzing', 'Reading your answers…'),
    },
    insight,
  });

  /* RN-6: re-rendering with the AI insight keeps the reader where they are. */
  if (insight && insight.status !== 'loading') return;
  const container = scrollContainer();
  if (container) container.scrollTop = 0;
}
