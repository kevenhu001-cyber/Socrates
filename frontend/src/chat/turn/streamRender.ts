import { createStreamPlayer } from '../../render/streamPlayer.ts';
import { publishReactChatRuntime } from '../../ui/chatRuntimePublisher.ts';
import type { TurnRuntimeState } from './runtimeState.ts';
import type { MessageOwnership } from './messageOwnership.ts';

/** One publication boundary for text, reasoning and playback state. */
export function createStreamingRenderController(
  context: {
    state: TurnRuntimeState;
    clientId: string;
    stillOwnsSlot(): boolean;
    patchOwnedMessage: MessageOwnership['patchOwnedMessage'];
  },
  smooth: boolean,
) {
  const state = context.state;
  let pendingThinking: number | null = null;
  let publishedReasoning = '';
  let publishedSeconds: number | undefined;
  let visibleText = '';
  let playbackState = 'idle';
  let disposed = false;

  function cancelThinkingFrame() {
    if (pendingThinking !== null) cancelAnimationFrame(pendingThinking);
    pendingThinking = null;
  }

  function publish(text: string, playback: string) {
    cancelThinkingFrame();
    if (disposed || !context.stillOwnsSlot()) return;
    const patch: Record<string, unknown> = {};
    const textChanged = visibleText !== text;
    if (textChanged) patch.rawText = text;
    if (playbackState !== playback) patch._playbackState = playback;
    if (
      publishedReasoning !== state.fullReasoning ||
      publishedSeconds !== state.reasoningDurationSec
    ) {
      if (state.fullReasoning) {
        patch.reasoningContent = state.fullReasoning;
        patch.reasoningDurationSec = state.reasoningDurationSec;
      }
    }
    if (!Object.keys(patch).length) return;
    if (!context.patchOwnedMessage(patch, true)) return;
    const playbackChanged = playbackState !== playback;
    visibleText = text;
    playbackState = playback;
    publishedReasoning = state.fullReasoning;
    publishedSeconds = state.reasoningDurationSec;
    publishReactChatRuntime(
      textChanged || playbackChanged
        ? { type: 'stream-delta', messageId: context.clientId, textLength: text.length }
        : { type: 'tool-run-updated', messageId: context.clientId },
    );
  }

  const player = createStreamPlayer({
    smooth,
    onFrame: (text, frame) => publish(text, frame.state),
    onStateChange: (playback) => publish(visibleText, playback),
  });

  state.cancelScheduledRender = () => {
    disposed = true;
    cancelThinkingFrame();
    player.dispose();
  };
  return {
    push(delta: string) {
      if (disposed || !delta || !context.stillOwnsSlot()) return;
      // The incoming text frame will carry the latest reasoning in one patch.
      cancelThinkingFrame();
      player.push(delta);
    },
    scheduleThinking(immediate: boolean) {
      if (disposed || !context.stillOwnsSlot()) return;
      if (immediate) publish(visibleText, playbackState);
      else if (player.playedLen() === player.totalLen() && pendingThinking === null) {
        pendingThinking = requestAnimationFrame(() => publish(visibleText, playbackState));
      }
    },
  };
}
