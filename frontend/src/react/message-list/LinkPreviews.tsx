import { Link, X } from '@openai/apps-sdk-ui/components/Icon';
import type { LinkPreviewItem } from '../../util/linkPreviews';

export function LinkPreviews({
  items,
  showMissingUrlHint = false,
}: {
  items: readonly LinkPreviewItem[];
  showMissingUrlHint?: boolean;
}) {
  if (!items.length && !showMissingUrlHint) return null;
  return (
    <div className="link-previews">
      {showMissingUrlHint ? (
        <div className="link-card err no-url-hint">
          <div className="link-card-head">
            <div className="link-card-host">
              <Link className="icon-inline" width={14} height={14} aria-hidden="true" /> No URL
              detected
            </div>
            <div className="link-card-status err">awaiting full link</div>
          </div>
          <div className="link-card-excerpt">
            You mentioned a site but the URL is missing or not in a form I can fetch. On your next
            turn, paste the full address including the <code>https://</code> prefix (for example,{' '}
            <code>https://www.topodrive.top/pricing</code>) and I&apos;ll read it for you.
          </div>
        </div>
      ) : (
        items.map((item, index) => (
          <div className={`link-card ${item.failed ? 'err' : 'ok'}`} key={`${item.url}-${index}`}>
            <div className="link-card-head">
              <div className="link-card-host">
                <Link className="icon-inline" width={14} height={14} aria-hidden="true" />{' '}
                {item.host}
              </div>
              <div className={`link-card-status${item.failed ? ' err' : ''}`}>
                {item.failed ? (
                  <X className="icon-inline" width={14} height={14} aria-hidden="true" />
                ) : null}{' '}
                {item.status}
              </div>
            </div>
            <a
              className="link-card-title"
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {item.title}
            </a>
            {item.excerpt && <div className="link-card-excerpt">{item.excerpt}</div>}
          </div>
        ))
      )}
    </div>
  );
}
