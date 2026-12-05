/* chat/branchManager.ts — In-place message branching (ChatGPT-style < 1 / 2 > navigation).
 *
 * When a user edits a message or regenerates an assistant response, a new branch
 * is created at that turn instead of destroying previous turns. Users can navigate
 * across alternative branches using the < 1 / 2 > branch switcher in the message toolbar.
 */

import { findMessageIndex } from './turn/messageActions.ts';
import { cancelActiveTurn } from './turn/cancelActiveTurn.ts';
import { dispatchSession, sessionStore } from '../store/index.ts';
import type { ChatMessageShape } from '../state/session.ts';
import { reportSwallow } from '../util/reportSwallow.ts';
import { publishReactChatRuntime } from '../ui/chatRuntimePublisher';
import { saveCurrentSession } from '../session/persistence.ts';
import type { ChatMessage } from '../react/types/domain.ts';

export interface MessageBranchVariant {
  clientId: string;
  id?: string;
  serverId?: string | null;
  role?: string;
  rawText?: string;
  html?: string | null;
  type?: string | null;
  attachments?: unknown[];
  toolCalls?: unknown[];
  turnRuntime?: unknown;
  reasoningContent?: string | null;
  reasoningDurationSec?: ChatMessage['reasoningDurationSec'];
  modelInfo?: ChatMessage['modelInfo'];
  summary?: ChatMessage['summary'];
  followingMessages?: ChatMessage[];
}

export interface MessageBranchInfo {
  currentIndex: number;
  variants: MessageBranchVariant[];
}

interface BranchSwitchContext {
  index: number;
  messages: ChatMessage[];
  currentMessage: ChatMessage;
  variants: MessageBranchVariant[];
  currentIndex: number;
}

function getBranchSwitchContext(
  messageId: string,
  targetIndex: number,
): BranchSwitchContext | null {
  const index = findMessageIndex(messageId);
  if (index < 0) return null;
  const messages = sessionStore.getState().messages as ChatMessage[];
  const currentMessage = messages[index];
  if (!currentMessage.branchInfo || !Array.isArray(currentMessage.branchInfo.variants)) return null;

  const { variants, currentIndex } = currentMessage.branchInfo;
  if (
    !Number.isInteger(targetIndex) ||
    !Number.isInteger(currentIndex) ||
    !variants[currentIndex] ||
    targetIndex < 0 ||
    targetIndex >= variants.length ||
    !variants[targetIndex] ||
    targetIndex === currentIndex
  )
    return null;
  return { index, messages, currentMessage, variants, currentIndex };
}

function stashActiveBranchVariant(
  variants: MessageBranchVariant[],
  currentIndex: number,
  currentMessage: ChatMessage,
  messages: ChatMessage[],
  index: number,
): void {
  variants[currentIndex] = {
    ...variants[currentIndex],
    clientId:
      variants[currentIndex]?.clientId || currentMessage.clientId || currentMessage.id || '',
    id: variants[currentIndex]?.id || currentMessage.id,
    serverId: typeof currentMessage.serverId === 'string' ? currentMessage.serverId : null,
    role: currentMessage.role,
    type: currentMessage.type,
    rawText: currentMessage.rawText,
    html: currentMessage.html,
    attachments: currentMessage.attachments ? currentMessage.attachments.slice() : [],
    toolCalls: currentMessage.toolCalls ? (currentMessage.toolCalls as unknown[]).slice() : [],
    turnRuntime: currentMessage.turnRuntime,
    reasoningContent: currentMessage.reasoningContent,
    reasoningDurationSec: currentMessage.reasoningDurationSec,
    modelInfo: currentMessage.modelInfo,
    summary: currentMessage.summary,
    followingMessages: messages.slice(index + 1),
  };
}

function createSwitchedMessage(
  currentMessage: ChatMessage,
  target: MessageBranchVariant,
  branchInfo: MessageBranchInfo,
): ChatMessage {
  return {
    ...currentMessage,
    clientId: target.clientId || currentMessage.clientId,
    id: target.id,
    // Database identity from a different variant must never survive a switch.
    serverId: target.serverId ?? null,
    role: target.role || currentMessage.role,
    type: target.type || currentMessage.type,
    rawText: target.rawText || '',
    html: target.html || null,
    attachments: (target.attachments as ChatMessage['attachments']) || [],
    toolCalls: (target.toolCalls as ChatMessage['toolCalls']) || [],
    turnRuntime: target.turnRuntime as ChatMessage['turnRuntime'],
    reasoningContent: target.reasoningContent || null,
    reasoningDurationSec: target.reasoningDurationSec ?? null,
    modelInfo: target.modelInfo ?? null,
    summary: target.summary ?? null,
    branchInfo,
  };
}

function replaceBranchSubtree(
  messages: ChatMessage[],
  index: number,
  switchedMessage: ChatMessage,
  target: MessageBranchVariant,
): ChatMessage[] {
  const prefix = messages.slice(0, index);
  const suffix = Array.isArray(target.followingMessages) ? target.followingMessages : [];
  return [...prefix, switchedMessage, ...suffix];
}

function snapshotBranchVariants(
  entry: ChatMessage,
  messages: ChatMessage[],
  index: number,
): MessageBranchVariant[] {
  const existing = entry.branchInfo;
  const variants = Array.isArray(existing?.variants)
    ? existing.variants.map((variant) => ({ ...variant }))
    : [];
  const activeIndex =
    Number.isInteger(existing?.currentIndex) &&
    existing!.currentIndex >= 0 &&
    existing!.currentIndex < variants.length
      ? existing!.currentIndex
      : 0;
  if (!variants[activeIndex]) {
    variants[activeIndex] = { clientId: entry.clientId || entry.id || `msg-${Date.now()}-0` };
  }
  stashActiveBranchVariant(variants, activeIndex, entry, messages, index);
  return variants;
}

/** Prepare branch info when starting a new user edit branch */
export function prepareUserEditBranch(
  messageId: string,
  newText: string,
): { branchInfo: MessageBranchInfo; entry: ChatMessage } | null {
  const idx = findMessageIndex(messageId);
  if (idx < 0) return null;
  const messages = sessionStore.getState().messages as ChatMessage[];
  const entry = messages[idx];
  if (entry.role !== 'user') return null;

  const variants = snapshotBranchVariants(entry, messages, idx);

  const newVariant: MessageBranchVariant = {
    clientId: `msg-edit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role: 'user',
    rawText: newText,
    html: null,
    attachments: entry.attachments ? entry.attachments.slice() : [],
    followingMessages: [],
  };
  const nextIndex = variants.length;
  variants.push(newVariant);

  const branchInfo: MessageBranchInfo = {
    currentIndex: nextIndex,
    variants,
  };
  return { branchInfo, entry };
}

/** Prepare branch info when starting an assistant regenerate branch */
export function prepareAssistantRegenerateBranch(
  messageId: string,
): { branchInfo: MessageBranchInfo; assistantEntry: ChatMessage; userEntry: ChatMessage } | null {
  const assistantIdx = findMessageIndex(messageId);
  if (assistantIdx < 0) return null;
  const messages = sessionStore.getState().messages as ChatMessage[];
  const currentAssistant = messages[assistantIdx];
  if (currentAssistant.role !== 'assistant') return null;

  let userIdx = assistantIdx - 1;
  while (userIdx >= 0 && messages[userIdx].role !== 'user') userIdx--;
  if (userIdx < 0) return null;
  const userEntry = messages[userIdx];

  const variants = snapshotBranchVariants(currentAssistant, messages, assistantIdx);

  const nextIndex = variants.length;
  const newVariant: MessageBranchVariant = {
    clientId: `msg-regen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    rawText: '',
    html: null,
    followingMessages: [],
  };
  variants.push(newVariant);

  const branchInfo: MessageBranchInfo = {
    currentIndex: nextIndex,
    variants,
  };
  return { branchInfo, assistantEntry: currentAssistant, userEntry };
}

/** Switch active branch version of a message */
export function switchMessageBranch(messageId: string, targetIndex: number): boolean {
  if (!getBranchSwitchContext(messageId, targetIndex)) return false;
  cancelActiveTurn('superseded');
  const context = getBranchSwitchContext(messageId, targetIndex);
  if (!context) return false;

  const { index, messages, currentMessage, variants, currentIndex } = context;
  const currentVariants = variants.map((variant) => ({ ...variant }));
  stashActiveBranchVariant(currentVariants, currentIndex, currentMessage, messages, index);

  const target = currentVariants[targetIndex];
  const updatedBranchInfo: MessageBranchInfo = {
    currentIndex: targetIndex,
    variants: currentVariants,
  };
  const switchedMessage = createSwitchedMessage(currentMessage, target, updatedBranchInfo);
  const nextMessages = replaceBranchSubtree(messages, index, switchedMessage, target);

  dispatchSession({
    type: 'session/replace-messages',
    payload: nextMessages as ChatMessageShape[],
  });
  publishReactChatRuntime({ type: 'state-synced', reason: 'message-branch-switched' });
  try {
    saveCurrentSession();
  } catch (error) {
    reportSwallow(error, 'branchManager.switchMessageBranch.save');
  }
  return true;
}
