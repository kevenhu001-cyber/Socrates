import { ChevronDown, Document } from '@openai/apps-sdk-ui/components/Icon';
import { SourceAvatar } from '../sources/SourceAvatar';
import { i18n } from '../../ui/legacyI18n.ts';
import { Button } from '../ui/Button';
import { openSourcesPanel } from '../sources/mount';
import { useSourcesPanel } from '../sources/sourcesStore';
import type { SourcesPanelItem } from '../sources/sourcesStore';

/**
 * The compact "Sources · n" pill under an answer. It opens the reader in the
 * transcript's second column instead of expanding a list in place.
 */
export function TurnSources({
  entryId,
  items,
}: Readonly<{ entryId: string; items: SourcesPanelItem[] }>) {
  const panel = useSourcesPanel();
  const isOpen = panel.isOpen && panel.entry?.key === entryId;
  if (!items.length) return null;
  const sites = new Map<string, SourcesPanelItem>();
  for (const item of items) {
    if (!item.host || sites.has(item.host)) continue;
    sites.set(item.host, item);
    if (sites.size === 3) break;
  }
  return (
    <Button
      type="button"
      className={`turn-sources${isOpen ? ' is-active' : ''}`}
      data-source-count={items.length}
      aria-haspopup="dialog"
      aria-controls="sourcesPanel"
      aria-expanded={isOpen}
      aria-label={i18n('citation.sourcesCount', 'Sources, {n}').replace(
        '{n}',
        String(items.length),
      )}
      onClick={(event) =>
        openSourcesPanel(
          {
            key: entryId,
            title: i18n('sources.title', 'Sources'),
            items,
          },
          event.currentTarget,
        )
      }
    >
      {sites.size ? (
        <span className="turn-sources-marks" aria-hidden="true">
          {[...sites.values()].map((item) => (
            <SourceAvatar
              key={item.host}
              url={item.url}
              host={item.host}
              className="turn-sources-mark"
            />
          ))}
        </span>
      ) : (
        <Document
          className="turn-sources-icon"
          width={14}
          height={14}
          aria-hidden="true"
          focusable="false"
        />
      )}
      <span className="turn-sources-label">{i18n('citation.sources', 'Sources')}</span>
      <span className="turn-sources-count" aria-hidden="true">
        {items.length}
      </span>
      <ChevronDown
        className="turn-sources-chevron"
        width={12}
        height={12}
        aria-hidden="true"
        focusable="false"
      />
    </Button>
  );
}
