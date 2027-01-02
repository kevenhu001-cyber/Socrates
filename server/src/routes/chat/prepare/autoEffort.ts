import { resolveModelCapability } from '../../../lib/modelCapabilities.js';
import type { ProviderMessage } from '../../../lib/providerMessageSchema.js';

/*
 * Auto reasoning-effort inference.
 *
 * When the user leaves the effort picker on Auto the client sends no
 * `reasoning_effort` and every turn — a one-word acknowledgement or a
 * multi-step proof alike — gets the provider default. This module makes
 * Auto mean what it says, with deliberately asymmetric rules:
 *
 *   - upgrade to 'high' only on strong complexity cues (explicit proof /
 *     derivation / debugging requests, embedded code or LaTeX math);
 *   - downgrade to 'low' only for messages that are unmistakably casual
 *     (short acknowledgements, greetings, "continue") in chat mode with no
 *     attachments — a short message PLUS an attachment is "look at this",
 *     not small talk, and tutor mode never downgrades because teaching
 *     quality is the product;
 *   - anything uncertain returns undefined, i.e. the provider default.
 *
 * 'low' is the floor, never 'none': Instant is unsupported on some models
 * and assertThinkingModeSupported throws for the combination, while every
 * capability entry either accepts a low effort or drops it harmlessly.
 */

const HIGH_CUES = [
  /\b(?:prove|proof|theorem|derive|derivation|step[- ]by[- ]step|debug(?:ging)?|troubleshoot|in[- ]depth)\b/i,
  /证明|推导|论证|逐步|分步讲解|调试|排查|深入分析/,
  /* Debugging intent: the user pastes a failure, which is multi-step causal
     analysis regardless of how short the question around it is. */
  /报错|崩溃|出错|不生效|报错信息/,
  /\b(?:traceback|stack ?trace|exception|error message|not working|doesn't work)\b/i,
  /```/,
  /\$\$[^$]+\$\$|\\(?:frac|sqrt|sum|int|lim|binom)\b/,
];

const CASUAL =
  /^(?:hi|hello|hey|ok(?:ay)?|yes|no|yeah|nope|thanks(?: a lot)?|thank you|thx|sure|continue|go on|sounds good|got it|好|好的|好嘞|嗯+|行|可以|谢谢|谢了|多谢|是的|对|没错|继续|你好|您好|在吗|再见|拜拜|明白|知道了|了解了)[\s!！。.…~～]*$/i;

function lastUserIndex(messages: ProviderMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === 'user') return index;
  }
  return -1;
}

/* Attachment pointers (`[Attached file: "Proof of Address.pdf" …]`) are
   single-line blocks the client appends for the model; filenames are not
   user intent, so a file called "Proof of Address" must not read as a proof
   request. Strip them before scanning for cues. */
function stripAttachmentPointers(text: string): string {
  return text.replace(/^\[Attached file:[^\n]*\]$/gm, '');
}

function messageTextAndParts(message: ProviderMessage): { text: string; hasParts: boolean } {
  if (!Array.isArray(message.content)) {
    return { text: String(message.content ?? ''), hasParts: false };
  }
  let text = '';
  let hasParts = false;
  for (const part of message.content) {
    if (part && typeof part === 'object' && (part as { type?: unknown }).type === 'text')
      text += `${(part as { text?: unknown }).text ?? ''}`;
    else hasParts = true;
  }
  return { text, hasParts };
}

export function inferAutoReasoningEffort(input: {
  messages: ProviderMessage[];
  mode: 'chat' | 'tutor';
}): 'low' | 'high' | undefined {
  const index = lastUserIndex(input.messages);
  if (index < 0) return undefined;
  const { text, hasParts } = messageTextAndParts(input.messages[index]);
  /* The client inlines attachments as text pointers, so a turn carrying a
     file does not set hasParts — detect the pointer before stripping it,
     or "继续" plus a PDF would read as small talk once the pointer is gone. */
  const hasAttachment = hasParts || /^\[Attached file:/m.test(text);
  const trimmed = stripAttachmentPointers(text).trim();
  if (!trimmed) return undefined;

  if (HIGH_CUES.some((cue) => cue.test(trimmed))) return 'high';

  if (
    input.mode === 'chat' &&
    !hasAttachment &&
    trimmed.length <= 30 &&
    CASUAL.test(trimmed.replace(/\s+/g, ' '))
  ) {
    /* An acknowledgement is small talk only when what it answers is. When
       the assistant just offered or produced complex work — "want me to
       derive it step by step?" — "yes" greenlights that work, and 'low'
       would sandbag exactly the turn that needs the depth. */
    for (let i = index - 1; i >= 0; i--) {
      if (input.messages[i].role !== 'assistant') continue;
      const prior = stripAttachmentPointers(
        messageTextAndParts(input.messages[i]).text,
      ).trim();
      if (!prior) return 'low';
      if (HIGH_CUES.some((cue) => cue.test(prior))) return undefined;
      return 'low';
    }
    return 'low';
  }
  return undefined;
}

/** Use the same effective effort in every chat transport's outbound prompt.
 *
 *  An explicit level carries its matching prompt rule. Auto (undefined) adds
 *  no rule at all: the wire request already leaves reasoning_effort unset, so
 *  the provider's own default governs. Injecting 'low' here made Auto quietly
 *  ask the model to stop deliberating even while the provider was thinking at
 *  medium, which is what made the thinking-strength control feel arbitrary. */
export function resolvePromptReasoningEffort(
  model: string,
  effort?: 'none' | 'low' | 'medium' | 'high',
): 'low' | 'medium' | 'high' | undefined {
  if (resolveModelCapability(model).thinking === 'not_applicable' || effort === 'none')
    return undefined;
  return effort;
}
