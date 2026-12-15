/**
 * Study panels for React DOM hosts: knowledge map, diagnostic and mistake
 * book. Hosts provide command wiring and persistence.
 */
export { KnowledgeMap, type KnowledgeMapProps } from './KnowledgeMap';
export { KnowledgeGraphView } from './KnowledgeGraphView';
export {
  DiagnosticPanel,
  type DiagnosticCommand,
  type DiagnosticCommandHandler,
  type DiagnosticOption,
  type DiagnosticResultsCopy,
  type DiagnosticInsight,
  type DiagnosticScreen,
  type RenderDiagnosticRich,
  type RenderDiagnosticText,
} from './DiagnosticPanel';
export { MistakeBook, type MistakeBookProps } from './MistakeBook';
export * from './strings';
export * from './model';
