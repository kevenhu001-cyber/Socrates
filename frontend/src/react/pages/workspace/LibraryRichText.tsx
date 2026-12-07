import { CodeBlockBase } from '@openai/apps-sdk-ui/components/CodeBlock';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Copy } from '@openai/apps-sdk-ui/components/Icon';
import { Animate } from '@openai/apps-sdk-ui/components/Transition';
import { Markdown } from '@openai/apps-sdk-ui/components/Markdown';
import { copyText } from '../../ui/clipboard';
import { useCopyFeedback } from '../../ui/useCopyFeedback';
import { i18n } from '../../../ui/legacyI18n.ts';
import './LibraryRichText.css';

// An uploaded document must not initiate passive network requests, inject raw
// markup, or treat relative links as application routes. HTTPS links remain
// navigable only when the reader chooses to open them.
function previewUrl(url: string, key: string): string | undefined {
  if (key !== 'href') return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed.href
      : undefined;
  } catch {
    return undefined;
  }
}

function SourcePreview({ language, value }: { language: string; value: string }) {
  const { state, copy } = useCopyFeedback(() => copyText(value), value);
  const announcement =
    state === 'copied'
      ? i18n('tool.copied', 'Copied')
      : state === 'failed'
        ? i18n('tool.copyFailed', 'Copy failed')
        : '';
  return (
    <CodeBlockBase>
      <div className="library-rich-code-actions">
        <Button
          type="button"
          variant="ghost"
          color="secondary"
          size="2xl"
          uniform
          aria-label={i18n('tool.copyCode', 'Copy')}
          onClick={copy}
        >
          <Copy aria-hidden="true" />
        </Button>
        <span className="sr-only" role="status">
          {announcement}
        </span>
      </div>
      <CodeBlockBase.Code language={value.length <= 50_000 ? language : 'text'}>
        {value}
      </CodeBlockBase.Code>
    </CodeBlockBase>
  );
}

export default function LibraryRichText({
  mode,
  language,
  value,
}: Readonly<{ mode: 'markdown' | 'code'; language: string; value: string }>) {
  return (
    <Animate
      as="div"
      className="library-rich-preview"
      transitionClassName="library-rich-preview-transition"
      transitionPosition="static"
      initial={{ opacity: 0 }}
      enter={{ duration: 160, timingFunction: 'var(--ui-ease-out)' }}
    >
      <div key="document">
        {mode === 'markdown' ? (
          <Markdown
            skipHtml
            disallowedElements={['img']}
            urlTransform={previewUrl}
            copyableCodeBlocks={false}
          >
            {value}
          </Markdown>
        ) : (
          <SourcePreview language={language} value={value} />
        )}
      </div>
    </Animate>
  );
}
