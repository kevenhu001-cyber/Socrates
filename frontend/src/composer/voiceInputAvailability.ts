/**
 * Capability probe for dictation. Kept in its own module so the composer can
 * present the right unavailable state before any microphone gesture.
 *
 * Insecure contexts and missing speech engines need different messages.
 */
export type VoiceInputUnavailable = 'https' | 'unsupported';

export function voiceInputUnavailableReason(): VoiceInputUnavailable | null {
  if (typeof window === 'undefined') return 'unsupported';
  if (window.isSecureContext === false) return 'https';
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  if (!win.SpeechRecognition && !win.webkitSpeechRecognition) return 'unsupported';
  return null;
}
