import { DetailSection, ImageOutput } from '@socrates/ui/turn';
import { SourceAvatar } from '../sources/SourceAvatar';
import { tf, translate } from '../../chat/toolPresentation/toolPresentationModel';
import type { PublicToolDetail } from './publicToolDetail';

export function ToolRunDetail({
  detail,
  inlineSources,
  onSourceFocus,
}: {
  detail: PublicToolDetail;
  inlineSources?: boolean;
  onSourceFocus?: () => void;
}) {
  const sourcesTitle = translate('tool.sources', 'Sources');
  const sourceContent = detail.sources.length ? (
    <>
      <div className="tool-source-results is-domain-only" data-testid="tool-sources">
        {detail.sources.map((source) => (
          <a
            key={source.host}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tool-source-chip"
            data-testid="tool-source"
            aria-label={source.host}
            onFocus={onSourceFocus}
          >
            <SourceAvatar
              url={source.url}
              host={source.host}
              className="tool-source-avatar is-favicon"
              testId="tool-source-monogram"
            />
            <span className="tool-source-domain is-compact" data-testid="tool-source-host">
              {source.host}
            </span>
          </a>
        ))}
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
