import { Fragment, useEffect, useRef } from 'react';
import type { SlashPaletteSnapshot } from '../../ui/slashPaletteView.ts';

function emptyMessage(query: string): string {
  return query
    ? 'No commands matching "/' + query + '". Press Esc to close.'
    : 'No templates yet. Connect an app in Plugins or add a template in Profile → Data.';
}

/** Connected apps carry their icon as SVG markup from the connector source; a
 * template carries a glyph, or nothing. */
function Icon({ icon }: { icon: string }) {
  if (icon.startsWith('<svg')) {
    return <span className="slash-command-icon" dangerouslySetInnerHTML={{ __html: icon }} />;
  }
  return <span className="slash-command-icon">{icon || 'pg'}</span>;
}

/**
 * The slash-command palette's contents. The shell (`#slashCommandPalette`, its
 * position and the `.visible` class) stays imperative in `chat/templateSlash.ts`
 * because it is re-anchored to the composer on every open; only what is inside
 * it is React. Rows and their group headers stay siblings of the glyph and the
 * key hints, which is what the palette's flex column expects.
 */
export function SlashCommandPalette({
  query,
  rows,
  selected,
  onPick,
  onHover,
}: SlashPaletteSnapshot) {
  const selectedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selected, rows]);

  return (
    <>
      <div className="slash-command-head">
        {'Commands'}
        {query ? ' — filter: /' + query : ''}
      </div>
      {rows.length === 0 ? (
        <div className="slash-command-empty">{emptyMessage(query)}</div>
      ) : (
        rows.map((row, index) => (
          <Fragment key={index}>
            {(index === 0 || rows[index - 1].kind !== row.kind) && (
              <div className="slash-command-group">
                {row.kind === 'app' ? 'Connected apps' : 'Prompt templates'}
              </div>
            )}
            <div
              ref={index === selected ? selectedRef : undefined}
              className={'slash-command-row' + (index === selected ? ' selected' : '')}
              data-slash-index={index}
              onClick={() => onPick(index)}
              onMouseEnter={() => onHover(index)}
            >
              <Icon icon={row.icon} />
              <div className="slash-command-main">
                <div className="slash-command-title">
                  {row.title}
                  <span className="slash-command-shortcut">{row.shortcut}</span>
                </div>
                <div className="slash-command-desc">{row.description}</div>
              </div>
            </div>
          </Fragment>
        ))
      )}
      <div className="slash-command-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          {' navigate'}
        </span>
        <span>
          <kbd>↵</kbd>
          {' insert'}
        </span>
        <span>
          <kbd>esc</kbd>
          {' close'}
        </span>
      </div>
    </>
  );
}
