import { normalizeTurnRuntime } from './turnRuntime.js';

// Some gateways deliver function envelopes as ordinary text. Never interpret
// them as calls. Keep only a possible tag prefix, even for an unclosed payload.
const dsmlNames = ['calls', 'function_calls', 'tool_calls', 'invoke', 'parameter'];
const dsmlTags = dsmlNames.flatMap((name) => [`<dsml${name}`, `</dsml${name}`]);

export function createToolMarkupFilter() {
  let pending = '';
  let hidden = '';
  let detected = false;
  let delimiter = '';
  let run = '';

  function settleRun() {
    if (!run) return;
    if (!delimiter && (run[0] === '`' || run.length >= 3)) delimiter = run;
    else if (delimiter === run || (delimiter.length >= 3 && run.startsWith(delimiter)))
      delimiter = '';
    run = '';
  }

  return {
    get detected() {
      return detected;
    },
    push(chunk) {
      if (!hidden && !pending && !run && !/[<`~]/.test(chunk)) return chunk;
      let out = '';
      for (const char of chunk) {
        if (!hidden && !pending) {
          if (char === '`' || char === '~') {
            if (run && run[0] !== char) settleRun();
            run += char;
            out += char;
            continue;
          }
          settleRun();
          if (delimiter || char !== '<') {
            out += char;
            continue;
          }
        }
        if (char === '<') {
          if (!hidden) out += pending;
          pending = '<';
          continue;
        }
        if (!pending) continue;
        pending += char;
        const key = pending.replace(/[|｜\s]/g, '').toLowerCase();
        const attributes = /\s/.test(char) && (key === '<dsmlinvoke' || key === '<dsmlparameter');
        if (!attributes && pending.length <= 96 && dsmlTags.some((tag) => tag.startsWith(key)))
          continue;
        const tag = /^<(\/?)dsml(\w+)>$/.exec(attributes ? key + '>' : key);
        const name = tag?.[2];
        if (tag && dsmlNames.includes(name) && /[|｜]/.test(pending)) {
          detected = true;
          if (!hidden && !tag[1]) hidden = name;
          else if (hidden === name && tag[1]) hidden = '';
        } else if (!hidden) out += pending;
        pending = '';
      }
      return out;
    },
    finish() {
      const truncated = /^<\s*\/?\s*[|｜\s]+dsml/i.test(pending);
      if (truncated) detected = true;
      const tail = hidden || truncated ? '' : pending;
      pending = '';
      return tail;
    },
  };
}

/** Keep persisted raw-text ranges aligned when storage strips controls/whitespace.
 * The clean text must be a subsequence of the original (no edits/reordering).
 * Live/reconnect snapshots continue using the original text and offsets. */
export function rebaseTurnRuntimeText(value, original, clean) {
  const runtime = normalizeTurnRuntime(value);
  if (!runtime || original === clean) return runtime;
  const points = new Set(runtime.uiSurfaces.map((surface) => surface.textOffset));
  for (const claim of runtime.claims || []) {
    points.add(claim.start);
    points.add(claim.end);
  }
  const mapped = new Map();
  let written = 0;
  for (let read = 0; read <= original.length; read++) {
    if (points.has(read)) mapped.set(read, written);
    if (written < clean.length && original[read] === clean[written]) written++;
  }
  if (written !== clean.length) return null;
  const claims = (runtime.claims || []).flatMap((claim) => {
    const start = mapped.get(claim.start),
      end = mapped.get(claim.end);
    if (start === undefined || end === undefined || end <= start) return [];
    return [{ ...claim, start, end, quote: clean.slice(start, end) }];
  });
  return {
    ...runtime,
    uiSurfaces: runtime.uiSurfaces.map((surface) => ({
      ...surface,
      textOffset: mapped.get(surface.textOffset) ?? clean.length,
    })),
    ...(runtime.claims ? { claims } : {}),
  };
}
