import { interfaceIcon } from '../../ui/icons/interfaceIcons';
import type { ExtensionDefinition } from '../types';

const icon = interfaceIcon('document', 18);
const STUDY_OUTLINE_PROMPT =
  'Create an exam-review outline for the material the user identifies in this chat or attaches. ' +
  'Match the language and course level. Organize it into core concepts, important formulas ' +
  'with conditions and symbol meanings, common mistakes, and three short self-check questions. ' +
  'Put the answer key after the questions. Skip sections that do not fit the material. ' +
  'Separate facts from any assumptions. Do not claim to have read an unavailable file or invent ' +
  'citations. If no topic or material is available, ask for it before writing an outline.';

export const studyOutlineExtension: ExtensionDefinition = {
  key: 'studyOutline',
  kind: 'template',
  nameKey: 'composer.studyOutline',
  nameFallback: 'Study outline',
  descriptionKey: 'composer.studyOutlineHint',
  descriptionFallback: 'Key concepts, formulas, pitfalls and self-checks',
  icon,
  systemPrompt: STUDY_OUTLINE_PROMPT,
  placement: { tools: 5 },
  onActivate(ctx) {
    ctx.setTemplate({
      key: 'studyOutline',
      title: ctx.t('composer.studyOutline', 'Study outline'),
      icon,
      hint: ctx.t('composer.studyOutlineHint', 'Key concepts, formulas, pitfalls and self-checks'),
      systemPrompt: STUDY_OUTLINE_PROMPT,
      body: '',
    });
    ctx.focusComposer();
  },
};
