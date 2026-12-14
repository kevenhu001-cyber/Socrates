import { createHash } from 'node:crypto';
import { z } from 'zod';
import { TOOL_NAMES } from '../tools/toolNames.js';
import { createResearchJob } from './researchJobs.js';

const researchArguments = z
  .object({
    query: z.string().trim().min(1).max(1000),
    format: z.enum(['report', 'comparison', 'brief']).optional().default('report'),
  })
  .strict();

const deliverableGuidance = {
  zh: {
    report: '',
    comparison:
      '成果形式：方案对比。用同一组标准比较各个选项，并附一张简洁的对照表。',
    brief: '成果形式：证据简报。先给简短结论，再区分最有力的证据与仍待回答的问题。',
  },
  en: {
    report: '',
    comparison:
      'Deliverable: compare the options against the same criteria and include a compact comparison table.',
    brief:
      'Deliverable: start with a brief conclusion, then separate the strongest evidence from open questions.',
  },
} as const;

export const START_DEEP_RESEARCH_TOOL = {
  type: 'function',
  function: {
    name: TOOL_NAMES.startDeepResearch,
    description:
      'Start a real background deep-research job only when the user explicitly asks for deep research, a sourced research report or evidence synthesis, or has selected Deep research mode. The job searches the web, builds a plan, shows progress and sources in this chat, and saves a sourced report. Infer scope, sources and deliverable from the conversation. Never ask the user to configure a plan, sources or format, and never show an intake form. If the request is already clear enough to begin, call this immediately. If one missing fact would materially change the research, ask one concise question in normal chat and wait for the answer. Do not call with a placeholder topic. Put all confirmed details into a self-contained query in the user language. After this tool succeeds, say in one short sentence that research has started. Do not also answer the research question. Never claim the report is finished before the background job finishes.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 1000,
          description:
            'A self-contained research brief in the user language, combining the question with every clarification already supplied.',
        },
        format: {
          type: 'string',
          enum: ['report', 'comparison', 'brief'],
          description:
            'Choose the most useful output automatically. Default to report; use comparison for choosing between options and brief for a compact evidence check.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
};

export class ResearchCreationError extends Error {}

export function researchBriefFromTool(input: unknown) {
  const parsed = researchArguments.safeParse(input);
  if (!parsed.success) {
    throw new ResearchCreationError(
      'Provide a focused research goal, and omit unknown scope, sources or deliverable preferences.',
    );
  }
  const language = /[\u3400-\u9fff]/.test(parsed.data.query) ? 'zh' : 'en';
  const guidance = deliverableGuidance[language][parsed.data.format];
  const brief = [parsed.data.query, guidance].filter(Boolean).join('\n\n');
  return brief.length <= 1200 ? brief : brief.slice(0, 1199).trimEnd() + '…';
}

export async function createResearchFromChat(
  args: unknown,
  context: { userId: string; turnId: string; sessionId: string; projectId: string | null },
) {
  const query = researchBriefFromTool(args);
  const idempotencyKey = createHash('sha256')
    .update(JSON.stringify([context.userId, context.turnId, context.sessionId, query]))
    .digest('hex')
    .slice(0, 64);
  return createResearchJob(context.userId, {
    query,
    sessionId: context.sessionId,
    projectId: context.projectId,
    idempotencyKey,
  });
}
