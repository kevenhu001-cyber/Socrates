import { memo, useLayoutEffect, useMemo, useRef } from 'react';

import { wireProseWidgets } from '../tool-run/wireProseWidgets';
import { LiveTextSegment } from '../tool-run/LiveTextSegment';
import type { ProseRenderer } from '../tool-run/proseRenderer';
import type { ToolCallRecord } from '../tool-run/toolRunModel';
import { LazyOpenUiBlock } from './LazyOpenUiBlock';
import { LazyIntelligentUiBlock } from './LazyIntelligentUiBlock';
import { splitIntelligentUiText } from '@socrates/core';
import { useLocaleRefresh } from '../rn/WebUiTheme';

interface IntelligentTextSegmentProps {
  text: string;
  live: boolean;
  prose: ProseRenderer;
  tools: ReadonlyArray<ToolCallRecord>;
  readOnly?: boolean;
}

function lastTextSegmentIndex(segments: ReturnType<typeof splitIntelligentUiText>): number {
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    if (segments[index].kind === 'text') return index;
  }
  return -1;
}

function SettledTextProse({ html }: { html: { __html: string } }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (host.current) wireProseWidgets(host.current);
  }, [html]);
  return (
    <div
      ref={host}
      className="tool-run-prose is-settled"
      data-prose-last="true"
      dangerouslySetInnerHTML={html}
    />
  );
}

/** Once streamed, keep the same block tree even when the turn settles. */
const TextProse = memo(function TextProse({
  text,
  live,
  prose,
}: {
  text: string;
  live: boolean;
  prose: ProseRenderer;
}) {
  const streamedRef = useRef(live);
  if (live) streamedRef.current = true;
  if (streamedRef.current) {
    return <LiveTextSegment text={text} live={live} settled={prose.settled} tail={prose.tail} />;
  }
  return <SettledTextProse html={prose.settled(text)} />;
});

/**
 * Render one prose segment while allowing native Socrates UI fences to live
 * inline between paragraphs. Tool ordering is untouched: this component only
 * splits the text range that toolRunLayout already assigned to prose.
 */
export const IntelligentTextSegment = memo(function IntelligentTextSegment({
  text,
  live,
  prose,
  tools,
  readOnly,
}: IntelligentTextSegmentProps) {
  useLocaleRefresh();
  /* The split is O(text length); memoizing keeps tool/prose identity churn
     from re-scanning the whole accumulated segment on every render. */
  const segments = useMemo(() => splitIntelligentUiText(text), [text]);
  // Keep the same keyed prose sequence before and after the first UI block
  // arrives. Switching from a single child to a keyed fragment remounts the
  // already painted answer and resets embedded widgets/reveal state.
  const liveTextIndex = live ? lastTextSegmentIndex(segments) : -1;
  return (
    <>
      {segments.map((segment, index) => {
        /* `end` grows on every streamed token for an open fence. Keying by the
           stable start offset preserves local slider/choice state while new
           JSONL records arrive and the same block expands in place. */
        const key = `${segment.kind}-${segment.start}`;
        if (segment.kind === 'ui') {
          if (segment.format === 'openui')
            return (
              <LazyOpenUiBlock
                key={key}
                source={segment.source}
                open={live && segment.open}
                readOnly={readOnly}
              />
            );
          return (
            <LazyIntelligentUiBlock
              key={key}
              source={segment.source}
              tools={tools}
              open={live && segment.open}
              readOnly={readOnly}
            />
          );
        }

        if (!segment.text) return null;
        return (
          <TextProse key={key} text={segment.text} live={index === liveTextIndex} prose={prose} />
        );
      })}
    </>
  );
});

export default IntelligentTextSegment;
