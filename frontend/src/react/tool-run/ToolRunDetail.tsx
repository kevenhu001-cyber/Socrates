import { useId } from 'react';
import { DetailSection, ImageOutput } from '@socrates/ui/turn';
import { SourceAvatar } from '../sources/SourceAvatar';
import { tf, translate } from '../../chat/toolPresentation/toolPresentationModel';
import type { PublicToolDetail } from './publicToolDetail';

export function ToolRunDetail({
  detail,
  inlineSources,
  showSourceTitles,
  onSourceFocus,
}: {
  detail: PublicToolDetail;
  inlineSources?: boolean;
  showSourceTitles?: boolean;
  onSourceFocus?: () => void;
}) {
  const sourceListId = useId();
  const sourcesTitle = translate('tool.sources', 'Sources');
  const sourceContent = detail.sources.length ? (
    <>
      <div
        className={`tool-source-results ${showSourceTitles ? 'is-result-list' : 'is-domain-only'}`}
        data-testid="tool-sources"
      >
        {detail.sources.map((source, index) => {
          const title =
            source.title && source.title !== source.url && source.title !== source.host
              ? source.title
              : '';
          const descriptionId =
            showSourceTitles && source.snippet ? `${sourceListId}-description-${index}` : undefined;
          return (
            <a
              key={source.host}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className={showSourceTitles ? 'tool-source-result' : 'tool-source-chip'}
              data-testid="tool-source"
              aria-label={showSourceTitles && title ? `${title} ${source.host}` : source.host}
              aria-describedby={descriptionId}
              onFocus={onSourceFocus}
            >
              <SourceAvatar
                url={source.url}
                host={source.host}
                className="tool-source-avatar is-favicon"
                testId="tool-source-monogram"
              />
              {showSourceTitles ? (
                <span className="tool-source-result-copy">
                  {title ? (
                    <span className="tool-source-result-title" dir="auto">
                      {title}
                    </span>
                  ) : null}
                  <span
                    className={title ? 'tool-source-domain is-compact' : 'tool-source-result-title'}
                    data-testid="tool-source-host"
                    dir="ltr"
                  >
                    {source.host}
                  </span>
                  {source.snippet ? (
                    <span className="tool-source-result-snippet" id={descriptionId} dir="auto">
                      {source.snippet}
                    </span>
                  ) : null}
                </span>
              ) : (
                <span className="tool-source-domain is-compact" data-testid="tool-source-host">
                  {source.host}
                </span>
              )}
            </a>
          );
        })}
      </div>
      {detail.siteCount > detail.sources.length ? (
        <span className="tool-source-more">
          {tf('tool.sourceSitesShown', 'Showing {n} of {total} sites', {
            n: detail.sources.length,
            total: detail.siteCount,
          })}
        </span>
      ) : null}
    </>
  ) : null;
  return (
    <>
      {sourceContent ? (
        inlineSources ? (
          <div className="tool-inline-source-detail" role="group" aria-label={sourcesTitle}>
            {sourceContent}
          </div>
        ) : (
          <DetailSection title={sourcesTitle} kind="sources">
            {sourceContent}
          </DetailSection>
        )
      ) : null}
      {detail.images.length ? (
        <DetailSection title={translate('tool.detail.images', 'Images')} kind="images">
          {detail.images.map((image) => (
            <ImageOutput
              key={image.id}
              uri={image.uri}
              alt={image.name || translate('tool.detail.images', 'Images')}
            />
          ))}
        </DetailSection>
      ) : null}
    </>
  );
}
