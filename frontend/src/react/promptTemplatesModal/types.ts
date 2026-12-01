export type { PromptTemplateData, PromptTemplatesSnapshot } from '../../state/promptTemplatesState';

declare global {
  interface Window {
    closePromptTemplatesModal?: () => void;
  }
}
