export function isImportLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
    message,
  );
}

/** Import cannot be aborted by browsers. Bound the caller's wait instead;
 * late resolution must never invoke a mount after recovery has been shown. */
export class ImportDeadlineError extends Error {
  constructor() {
    super('Module loading timed out');
    this.name = 'ImportDeadlineError';
  }
}

interface RetryImportOptions {
  timeoutMs?: number;
  maxAttempts?: number;
  wait?: (milliseconds: number) => Promise<void>;
}

/** One deadline for the complete retry sequence, not one per attempt.
 * Evaluation failures and deadlines are never retried automatically. */
export async function retryImport<T>(
  load: () => Promise<T>,
  {
    timeoutMs = 12000,
    maxAttempts = 3,
    wait = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  }: RetryImportOptions = {},
): Promise<T> {
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new ImportDeadlineError());
    }, timeoutMs);
  });
  const attemptLoad = async (): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      if (expired) throw new ImportDeadlineError();
      try {
        return await load();
      } catch (error) {
        if (expired || attempt + 1 >= maxAttempts || !isImportLoadError(error)) throw error;
        await wait(attempt === 0 ? 250 : 1000);
      }
    }
  };
  try {
    return await Promise.race([attemptLoad(), deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
