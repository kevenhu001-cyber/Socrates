import { createContext } from 'react';

type Listener = (origin?: object) => void;

// One queue per mounted surface. Serializing dispatch lets two simultaneous
// functional updates both observe the last accepted snapshot.
export class ProgramState {
  private values = new Map<string, string>();
  readonly listeners = new Set<Listener>();
  private tail = Promise.resolve();

  enqueue(task: () => Promise<void>) {
    this.tail = this.tail.then(task, task);
  }

  snapshot() {
    return [...this.values];
  }

  apply(changes: unknown, event: boolean, origin?: object) {
    if (!Array.isArray(changes) || changes.length > 32) throw new Error();
    const next = new Map(this.values);
    let changed = false;
    for (const pair of changes) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error();
      const [key, json] = pair;
      if (
        typeof key !== 'string' ||
        !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) ||
        typeof json !== 'string'
      )
        throw new Error();
      JSON.parse(json);
      if (next.has(key) && (!event || next.get(key) === json)) continue;
      next.set(key, json);
      changed = true;
    }
    if (next.size > 32 || JSON.stringify([...next]).length > 16000) throw new Error();
    if (changed) {
      this.values = next;
      for (const notify of this.listeners) notify(origin);
    }
  }
}
export const ProgramContext = createContext<ProgramState | null>(null);
