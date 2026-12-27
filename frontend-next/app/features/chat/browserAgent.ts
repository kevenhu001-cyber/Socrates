import { api, apiResponse } from '../../lib/api';

export function browserCommand<T = { ok: true }>(command: object, signal?: AbortSignal) {
  return api<T>('/api/v2/browser', { method: 'POST', body: JSON.stringify(command), signal });
}

export interface Frame {
  width?: number;
  height?: number;
  image: string;
  url: string;
}

export async function watchBrowser(
  id: string,
  signal: AbortSignal,
  render: (frame: Frame) => void,
) {
  const response = await apiResponse('/api/v2/browser', {
    method: 'POST',
    body: JSON.stringify({ id, op: 'stream' }),
    signal,
  });
  if (!response.ok || !response.body) throw new Error('Stream unavailable');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    if (lines.length) render(JSON.parse(lines[lines.length - 1]));
  }
}

interface Control {
  index: number;
  label: string;
  action: 'click' | 'select' | 'fill';
  options: string[];
  x: number;
  y: number;
}
interface Observation {
  snapshot: string;
  controls: Control[];
}
interface Decision {
  action: string;
  index?: number;
  value?: string;
  direction?: string;
  message?: string;
}
interface Task {
  id: string;
  revision: number;
  providerId: string;
  task: string;
  signal: AbortSignal;
  highlight: (target?: Control) => void;
  confirm: (target: Control, value?: string) => Promise<void>;
  progress: (step: number) => void;
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, 650);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

export async function runBrowserTask({
  id,
  revision,
  providerId,
  task,
  signal,
  highlight,
  confirm,
  progress,
}: Task) {
  const { lease, prompt } = await browserCommand<{ lease: string; prompt: string }>(
    { op: 'grant', id, revision },
    signal,
  );
  const history: object[] = [];
  for (let step = 1; step <= 16; step++) {
    signal.throwIfAborted();
    progress(step);
    const { snapshot, controls } = await browserCommand<Observation>(
      { op: 'observe', id, lease },
      signal,
    );
    const response = await api<{ content: string }>('/api/v2/chat', {
      method: 'POST',
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
      body: JSON.stringify({
        providerId,
        mode: 'chat',
        max_tokens: 512,
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: JSON.stringify({ task, history, controls }) },
        ],
      }),
    });
    signal.throwIfAborted();
    const decision: Decision = JSON.parse(
      response.content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''),
    );
    const { action, index, value } = decision;
    if (action === 'done' || action === 'manual') {
      return typeof decision.message === 'string' ? decision.message.slice(0, 400) : '';
    }
    if (action === 'scroll' && (decision.direction === 'up' || decision.direction === 'down')) {
      await browserCommand(
        { op: 'scroll', id, lease, delta: decision.direction === 'up' ? -460 : 460 },
        signal,
      );
      history.push({ action, direction: decision.direction });
    } else {
      const target = typeof index === 'number' ? controls[index] : undefined;
      if (!target || target.action !== action) throw new Error('Unknown control');
      if (
        action !== 'click' &&
        (typeof value !== 'string' ||
          !value ||
          value.length > 2000 ||
          (action === 'fill' ? !task.includes(value) : !target.options.includes(value)))
      ) {
        throw new Error('Unexpected field value');
      }
      highlight(target);
      await pause(signal);
      if (action === 'click' || (action === 'select' && !task.includes(value!)))
        await confirm(target, action === 'select' ? value : undefined);
      signal.throwIfAborted();
      await browserCommand(
        {
          op: 'act',
          id,
          lease,
          snapshot,
          index,
          action,
          value: action === 'click' ? undefined : value,
        },
        signal,
      );
      history.push({ action, label: target.label, index });
    }
    await pause(signal);
    highlight();
  }
  throw new Error('Step limit');
}
