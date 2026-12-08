import type { SettingsPreferencePatch } from './settings.types';

export interface PreferenceAccount {
  preferences?: unknown;
  customInstructions?: unknown;
}

type Patch = SettingsPreferencePatch;
type Write = (path: string, body: Patch, signal: AbortSignal) => Promise<PreferenceAccount>;
type Status = 'idle' | 'saving' | 'error' | 'saved';

interface Session {
  account: PreferenceAccount | null;
  controller: AbortController;
  tail: Promise<void>;
  pending: number;
  failed: Map<string, unknown>;
}

/** The API returns full account snapshots. Order the writes, not just their UI
 * acknowledgments; a response guard alone cannot order the persisted values. */
export function createPreferenceWriter(
  getAccount: () => PreferenceAccount | null,
  write: Write,
  publish: (status: Status, retry?: () => void) => void,
) {
  let session: Session | undefined;
  function syncAccount() {
    const account = getAccount();
    if (!session || session.account !== account) {
      session?.controller.abort();
      session = {
        account,
        controller: new AbortController(),
        tail: Promise.resolve(),
        pending: 0,
        failed: new Map(),
      };
      publish('idle');
    }
    return session;
  }
  function save(owner: PreferenceAccount | null, patch: Patch): Promise<void> {
    const ctx = syncAccount();
    if (!owner || ctx.account !== owner) return Promise.resolve();
    const entries = Object.entries(patch);
    if (!entries.length) return Promise.resolve();
    ++ctx.pending;
    publish('saving');
    const isCurrent = () => ctx === session && getAccount() === owner;
    const send = async (path: string, fields: [string, unknown][], key: keyof PreferenceAccount) => {
      if (!fields.length || !isCurrent()) return;
      try {
        const result = await write(path, Object.fromEntries(fields), ctx.controller.signal);
        if (!isCurrent()) return;
        if (Object.prototype.hasOwnProperty.call(result, key)) owner[key] = result[key];
        for (const [field] of fields) ctx.failed.delete(field);
      } catch {
        if (isCurrent()) {
          for (const [field, value] of fields) ctx.failed.set(field, value);
        }
      }
    };
    ctx.tail = ctx.tail.then(async () => {
      const prefs = entries.filter(([key]) => key !== 'customInstructions');
      const instructions = entries.filter(([key]) => key === 'customInstructions');
      await send('/api/users/me/preferences', prefs, 'preferences');
      await send('/api/users/me', instructions, 'customInstructions');
      --ctx.pending;
      if (!isCurrent() || ctx.pending) return;
      if (!ctx.failed.size) {
        publish('saved');
        return;
      }
      publish('error', () => {
        if (!isCurrent() || ctx.pending || !ctx.failed.size) return;
        void save(owner, Object.fromEntries(ctx.failed));
      });
    });
    return ctx.tail;
  }
  return { save, syncAccount };
}
