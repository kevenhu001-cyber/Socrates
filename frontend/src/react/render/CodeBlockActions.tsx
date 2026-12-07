import { useEffect, useReducer } from 'react';
import { Check, Copy, ExclamationMarkCircle, Expand } from '@openai/apps-sdk-ui/components/Icon';
import { Button } from '../ui/v3/button';
import { copyText } from '../ui/clipboard';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import { openVizModalRaw } from '../../render/vizStubs.ts';
import { esc } from '../../render/text.ts';
import { i18n } from '../../ui/legacyI18n.ts';

export interface CodeBlockActionsProps {
  codeElement: HTMLElement;
  language: string;
}

function translate(key: string, fallback: string): string {
  return i18n(key, fallback);
}

export function CodeBlockActions({ codeElement, language }: CodeBlockActionsProps) {
  const { state: copyState, copy: copyCode } = useCopyFeedback(async () => {
    const text = codeElement.querySelector('code')?.textContent || '';
    return text ? copyText(text) : false;
  });
  const [, refreshLang] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    document.addEventListener('socrates:langchange', refreshLang);
    return () => document.removeEventListener('socrates:langchange', refreshLang);
  }, []);

  function expandCode() {
    const code = codeElement.querySelector('code')?.textContent || '';
    const html = `<pre style="margin:0;border:0;background:transparent;padding:18px 20px;font-family:var(--font-mono);font-size:13px;line-height:1.6;color:var(--ui-text-secondary);white-space:pre-wrap;word-break:break-word;max-height:calc(100vh - 120px);overflow:auto"><code>${esc(code)}</code></pre>`;
    openVizModalRaw(html, `${language || 'code'} source`);
  }

  const copyLabel =
    copyState === 'copied'
      ? translate('tool.copied', 'Copied')
      : copyState === 'failed'
        ? translate('tool.copyFailed', 'Copy failed')
        : translate('tool.copyCode', 'Copy');

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="code-block-expand"
        aria-label={translate('tool.expand', 'Expand')}
        title={translate('tool.expand', 'Expand')}
        onClick={expandCode}
      >
        <Expand aria-hidden="true" focusable="false" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={`code-block-copy${copyState === 'copied' ? ' copied' : ''}${copyState === 'failed' ? ' copy-failed' : ''}`}
        aria-label={copyLabel}
        title={copyLabel}
        onClick={copyCode}
      >
        {copyState === 'copied' ? (
          <Check aria-hidden="true" focusable="false" />
        ) : copyState === 'failed' ? (
          <ExclamationMarkCircle aria-hidden="true" focusable="false" />
        ) : (
          <Copy aria-hidden="true" focusable="false" />
        )}
        <span
          className="code-block-copy-label"
          data-copy-success={translate('tool.copied', 'Copied')}
          data-copy-failed={translate('tool.copyFailed', 'Copy failed')}
        >
          <span>{copyLabel}</span>
        </span>
      </Button>
      <span className="visually-hidden" role="status">
        {copyState === 'idle' ? '' : copyLabel}
      </span>
    </>
  );
}
