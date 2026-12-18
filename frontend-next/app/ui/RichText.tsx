import { memo, useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { useDisplayPrefs } from '../lib/display';
import { mathLabelSource } from '../lib/latex';
import { MATH_HINT, loadedKatex, preloadKatexPlugins } from '../lib/mathHint';
import { mathText } from '../lib/mathText';
import { Skeleton } from './Skeleton';

const mathRemarkPlugins = [remarkGfm, remarkMath];
const plainRemarkPlugins = [remarkGfm];

type RehypePlugins = NonNullable<ComponentPropsWithoutRef<typeof ReactMarkdown>['rehypePlugins']>;
const noRehypePlugins: RehypePlugins = [];

// A warm cache must typeset on the first render, including virtualized rows.
function useKatexPlugins(active: boolean) {
  const [plugins, setPlugins] = useState<RehypePlugins | undefined>(() => loadedKatex);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || plugins) return;
    let live = true;
    void preloadKatexPlugins().then(
      (loaded) => {
        if (live) setPlugins(loaded);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [active, plugins]);
  return { plugins: active ? plugins : undefined, pending: active && !plugins && !failed };
}

/* Inline math inside a label (`$f(z)=z^2$`) reads as a phrase, not a
   paragraph: the block wrapper would break the line inside a control. */
const inlineTags = [
  'span',
  'em',
  'strong',
  'del',
  'code',
  'br',
  'sub',
  'sup',
  'svg',
  'path',
  'line',
  'math',
  'semantics',
  'annotation',
  'annotation-xml',
  'mrow',
  'mi',
  'mo',
  'mn',
  'ms',
  'mtext',
  'mfrac',
  'msup',
  'msub',
  'msubsup',
  'munder',
  'mover',
  'munderover',
  'msqrt',
  'mroot',
  'mtable',
  'mtr',
  'mtd',
  'mspace',
  'mpadded',
  'mphantom',
  'menclose',
  'mstyle',
];
const inlineComponents: Components = { p: ({ children }) => <>{children}</> };
/* Anchors stay out of the default inline allowlist because that renderer also
   sits inside control labels; prose lines that are not controls opt in. */
const inlineLinkTags = [...inlineTags, 'a'];

/**
 * Shared Markdown/GFM/KaTeX text for model- and tool-authored copy outside
 * the streaming message primitive. The caller owns typography through
 * `className`; `inline` keeps the result valid inside buttons and labels.
 */
export const RichText = memo(function RichText({
  text,
  inline = false,
  links = false,
  className,
  skeletonClassName,
  components,
}: Readonly<{
  text: string;
  inline?: boolean;
  links?: boolean;
  className?: string;
  skeletonClassName?: string;
  components?: Components;
}>) {
  const showMath = useDisplayPrefs((state) => state.showMath);
  const source = inline && showMath ? (mathLabelSource(text) ?? text) : text;
  const wantsMath = showMath && MATH_HINT.test(source);
  const { plugins: katex, pending } = useKatexPlugins(wantsMath);
  const mathReady = wantsMath && katex != null;
  if (!text.trim()) return null;
  if (pending) return <Skeleton data-typesetting className={skeletonClassName} />;
  if (inline && !/[$*~_[<\\\x60]/.test(source)) return <>{text}</>;
  const body = (
    <ReactMarkdown
      remarkPlugins={mathReady ? mathRemarkPlugins : plainRemarkPlugins}
      rehypePlugins={mathReady && katex ? katex : noRehypePlugins}
      components={inline ? inlineComponents : components}
      allowedElements={inline ? (links ? inlineLinkTags : inlineTags) : undefined}
      unwrapDisallowed
    >
      {mathReady ? mathText(source) : text}
    </ReactMarkdown>
  );
  /* `inline` sits inside a control's label, which is a span: a div there
     would be invalid nesting and some browsers reparent it. */
  return inline ? (
    <span className={className} data-rich-text>
      {body}
    </span>
  ) : (
    <div className={className} data-rich-text>
      {body}
    </div>
  );
});
