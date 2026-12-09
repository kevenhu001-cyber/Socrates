import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { lazy, Suspense, useState, type FC } from 'react';
import 'katex/dist/katex.min.css';
import { CheckIcon, CopyIcon } from '../../ui/icons';
import { useLanguage } from '../../lib/language';
import styles from './chat.module.css';

const MermaidDiagram = lazy(() => import('./Mermaid'));
const VizCard = lazy(() => import('./VizCard'));

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

/** Fences that render as their own card own their chrome: a code header strip
 *  above the card would repeat the same language label twice. */
const CARD_LANGUAGES = new Set(['plot', 'html', 'viz', 'svg']);

function CodeHeader({ language, code }: { language?: string; code: string }) {
  const t = useLanguage();
  const [copied, setCopied] = useState(false);
  if (language && CARD_LANGUAGES.has(language)) return null;
  const copy = () => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }).catch(() => {
      // Clipboard access can be denied; the code stays selectable either way.
    });
  };
  const label = copied ? t({ en: 'Copied', zh: '已复制' }) : t({ en: 'Copy code', zh: '复制代码' });
  /* A mermaid fence draws on the canvas rather than in a code sheet, so its
     header drops the sheet fill instead of floating a grey strip over the
     diagram. The copy action stays. */
  const headerClass = language === 'mermaid' ? `${styles.codeHeader} ${styles.mermaidHeader}` : styles.codeHeader;
  return <div className={headerClass} data-language={language || undefined}>
    <span className={styles.codeLanguage}>{language}</span>
    <button type="button" className={styles.codeCopy} onClick={copy} aria-label={label} title={label}>
      {copied ? <CheckIcon size={14} aria-hidden /> : <CopyIcon size={14} aria-hidden />}
    </button>
  </div>;
}

const MermaidSyntax: FC<{ code: string }> = ({ code }) => (
  <Suspense fallback={<code className={styles.mermaidFallback}>{code}</code>}>
    <MermaidDiagram code={code} />
  </Suspense>
);

/* ```plot / ```html / ```viz / ```svg render in their own sandboxed frame,
   matching the legacy renderer. The fence text stays selectable as the
   fallback while the card chunk loads. */
function vizSyntax(language: string) {
  return ({ code }: { code: string }) => (
    <Suspense fallback={<pre className={styles.vizFallback}>{code}</pre>}>
      <VizCard language={language} source={code} />
    </Suspense>
  );
}

const componentsByLanguage = {
  mermaid: { SyntaxHighlighter: MermaidSyntax },
  plot: { SyntaxHighlighter: vizSyntax('plot') },
  html: { SyntaxHighlighter: vizSyntax('html') },
  viz: { SyntaxHighlighter: vizSyntax('viz') },
  svg: { SyntaxHighlighter: vizSyntax('svg') },
};

export default function Markdown({ preprocess }: { preprocess?: (text: string) => string }) {
  return <MarkdownTextPrimitive
    className={styles.markdown}
    preprocess={preprocess}
    remarkPlugins={remarkPlugins}
    rehypePlugins={rehypePlugins}
    components={{ CodeHeader }}
    componentsByLanguage={componentsByLanguage}
  />;
}

/* Inline math inside a label (`$f(z)=z^2$`) reads as a phrase, not a
   paragraph: the block wrapper would break the line inside a control. */
const inlineComponents: Components = { p: ({ children }) => <>{children}</> };

/**
 * Markdown for text that is not a message part — surface prose and learning
 * card bodies. Same pipeline as the transcript, so `$…$`, `$$…$$` and tables
 * typeset the same way in both places. `inline` drops the paragraph wrapper.
 */
export function RichText({ text, inline = false }: { text: string; inline?: boolean }) {
  if (!text.trim()) return null;
  const body = <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins}
    components={inline ? inlineComponents : undefined}>{text}</ReactMarkdown>;
  /* `inline` sits inside a control's label, which is a span: a div there
     would be invalid nesting and some browsers reparent it. */
  return inline
    ? <span className={styles.markdown} data-rich-text>{body}</span>
    : <div className={styles.markdown} data-rich-text>{body}</div>;
}
