/**
 * Composer chrome (control rail), DOM-free. A host keeps its rich editor
 * contract (paste attachments, shortcuts, IME, extension tokens) and renders
 * these controls around it.
 */
export {
  ComposerControls,
  type ComposerControlsProps,
  type ComposerToolsControl,
  type ComposerEffortControl,
  type ComposerMicControl,
  type ComposerPrimaryControl,
} from './ComposerControls';
export { ComposerFrame, type ComposerFrameProps } from './ComposerFrame';
