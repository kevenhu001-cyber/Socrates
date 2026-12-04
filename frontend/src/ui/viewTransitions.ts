/**
 * Native snapshots are optional visual polish, never the owner of a state
 * mutation. Keep the mutation ordered even when the browser defers the
 * update callback until the next paint or skips an older snapshot.
 */
import { prefersMinimalSurfaceMotion } from './motion/index.ts';

type PendingTransition = {
  transition?: ViewTransition;
  apply: () => void;
};
let activeTransition: PendingTransition | null = null;

function skipSnapshot(transition?: ViewTransition): void {
  try {
    transition?.skipTransition();
  } catch {
    /* empty-catch: intentional — snapshot cancellation is optional;
       a browser adapter failure must not drop the underlying mutation. */
  }
}

function flushPreviousTransition(): void {
  const previous = activeTransition;
  activeTransition = null;
  if (!previous) return;
  skipSnapshot(previous.transition);
  // skipTransition does not promise to run the update callback inline.
  // Commit it before capturing a newer state; its later callback is inert.
  previous.apply();
}

/**
 * Run a synchronous DOM mutation in one native crossfade when supported.
 * Callers must not await network work in the callback.
 */
export function withViewTransition(update: () => void): void {
  flushPreviousTransition();
  if (typeof document === 'undefined' || prefersMinimalSurfaceMotion()) {
    update();
    return;
  }
  const start = document.startViewTransition?.bind(document);
  if (typeof start !== 'function') {
    update();
    return;
  }
  let invoked = false;
  const entry: PendingTransition = {
    apply: () => {
      if (invoked) return;
      invoked = true;
      update();
    },
  };
  activeTransition = entry;
  try {
    const transition = start(entry.apply);
    entry.transition = transition;
    // An inline adapter can dispatch a newer transition from its callback.
    if (activeTransition !== entry) skipSnapshot(transition);
    const finish = () => {
      if (activeTransition === entry) activeTransition = null;
    };
    void transition.ready?.catch(() => {
      /* superseded snapshot */
    });
    void transition.updateCallbackDone?.catch(() => {
      /* finished rejects as well; cleanup below */
    });
    void transition.finished?.then(finish, finish);
  } catch (error) {
    if (activeTransition === entry) activeTransition = null;
    if (invoked) throw error;
    entry.apply();
  }
}

/** Feature detection must not cache SSR or an obsolete document's result. */
export function hasViewTransitions(): boolean {
  return typeof document !== 'undefined' && typeof document.startViewTransition === 'function';
}
