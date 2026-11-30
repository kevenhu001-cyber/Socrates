/** Keep the answer renderer lazy and share its load with composer prefetch. */
import { lazy, Suspense } from 'react';
import type { AssistantTurnProps } from './AssistantTurn';
import { retryImport } from '../../util/retryImport';

let turnModule: Promise<typeof import('./AssistantTurn')> | null = null;

export function preloadAssistantTurn(): Promise<typeof import('./AssistantTurn')> {
  turnModule ??= retryImport(() => import('./AssistantTurn')).catch((error: unknown) => {
    turnModule = null;
    throw error;
  });
  return turnModule;
}

const AssistantTurnImpl = lazy(() =>
  preloadAssistantTurn().then(({ AssistantTurn }) => ({ default: AssistantTurn })),
);

export function LazyAssistantTurn(props: AssistantTurnProps) {
  /* No stand-in markup: the stored HTML and the turn renderer use different
     prose wrappers, so painting one and swapping to the other would restyle
     the answer mid-load. The boundary stays empty for the one fetch. */
  return (
    <Suspense fallback={null}>
      <AssistantTurnImpl {...props} />
    </Suspense>
  );
}
