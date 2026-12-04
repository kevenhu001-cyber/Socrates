import { lazy, Suspense, useState } from 'react';
import { Button } from '../ui/v3/button';
import { Images } from 'lucide-react';
import { SourceAvatar } from '../sources/SourceAvatar';
import { i18n } from '../../ui/legacyI18n';
import type { ToolCallRecord } from './toolRunModel.types';

const Lightbox = lazy(() =>
  import('../intelligent-ui/ImageLightbox').then((module) => ({ default: module.ImageLightbox })),
);
const MEDIA_IMAGE = '/api/v2/intelligent-ui/image';
const IMAGE_PATH = /^\/api\/(?:v2\/)?intelligent-ui\/image\?/;
const THUMBNAILS = 3;

interface WebImage {
  src: string;
  alt: string;
  sourceUrl: string;
  host: string;
  caption?: string;
}

function httpUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 2800) return null;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function upstreamImage(value: unknown): URL | null {
  if (typeof value === 'string' && IMAGE_PATH.test(value)) {
    return httpUrl(new URLSearchParams(value.slice(value.indexOf('?') + 1)).get('url'));
  }
  return httpUrl(value);
}

function imagesOf(results: ToolCallRecord['results'], answerText: string): WebImage[] {
  const images: WebImage[] = [];
  const seen = new Set<string>();
  for (const result of Array.isArray(results) ? results.slice(0, 12) : []) {
    if (!result || typeof result !== 'object') continue;
    const item = result as Record<string, unknown>;
    const origin = httpUrl(item.sourceUrl);
    const upstream = upstreamImage(item.thumbnailUrl) ?? upstreamImage(item.url);
    if (!origin || !upstream || upstream.protocol !== 'https:') continue;
    upstream.hash = '';
    const src = `${MEDIA_IMAGE}?url=${encodeURIComponent(upstream.href)}`;
    if (seen.has(src)) continue;
    // Older turns may explicitly embed these images as Markdown. Keep those
    // in their authored positions rather than showing them twice.
    if (
      [src, item.url, item.thumbnailUrl].some(
        (href) => typeof href === 'string' && answerText.includes('](' + href),
      )
    )
      continue;
    seen.add(src);
    const host = origin.hostname.replace(/^www\./i, '');
    const alt = typeof item.title === 'string' ? item.title.trim().slice(0, 200) : '';
    const credits = [item.author, item.license]
      .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
      .map((value) => value.trim().slice(0, 120))
      .join(' · ');
    images.push({
      src,
      alt: alt || host,
      sourceUrl: origin.href,
      host,
      caption: credits || undefined,
    });
    if (images.length === 8) break;
  }
  return images;
}

function ImageTile({
  item,
  additional,
  onOpen,
  onFail,
}: {
  item: WebImage;
  additional: number;
  onOpen: () => void;
  onFail: () => void;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="inline-web-image-tile">
      {failed ? (
        <div className="inline-web-image-missing" role="status">
          {i18n('webImages.unavailable', 'Image unavailable')}
        </div>
      ) : (
        <Button
          variant="surface"
          size="surface"
          className="inline-web-image-open"
          aria-label={item.alt}
          onClick={onOpen}
        >
          <img
            src={item.src}
            alt={item.alt}
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => {
              setFailed(true);
              onFail();
            }}
          />
          {additional > 0 && (
            <span className="inline-web-image-more" aria-hidden="true">
              <Images size={14} aria-hidden="true" /> +{additional}
            </span>
          )}
        </Button>
      )}
      <a
        className="inline-web-image-source"
        href={item.sourceUrl}
        title={item.caption || item.host}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={i18n('webImages.source', 'Image source') + ': ' + item.host}
      >
        <SourceAvatar url={item.sourceUrl} host={item.host} className="inline-web-image-site" />
        <span>{item.host}</span>
      </a>
    </div>
  );
}

export function InlineWebImages({
  results,
  answerText,
}: {
  results: ToolCallRecord['results'];
  answerText: string;
}) {
  const images = imagesOf(results, answerText);
  const [active, setActive] = useState<string | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  if (!images.length) return null;
  const available = images.filter((item) => !failed.has(item.src));
  const initialIndex = available.findIndex((item) => item.src === active);
  const count = Math.min(images.length, THUMBNAILS);
  return (
    <figure
      className={`inline-web-images is-${count === 1 ? 'single' : count === 2 ? 'pair' : 'collage'}`}
      aria-label={i18n('webImages.title', 'Images from the web')}
      data-testid="inline-web-images"
    >
      {images.slice(0, THUMBNAILS).map((item, index) => (
        <ImageTile
          key={item.src}
          item={item}
          additional={index === THUMBNAILS - 1 ? images.length - THUMBNAILS : 0}
          onOpen={() => setActive(item.src)}
          onFail={() => setFailed((current) => new Set([...current, item.src]))}
        />
      ))}
      {active !== null && available.length > 0 && (
        <Suspense fallback={null}>
          <Lightbox
            images={available}
            initialIndex={Math.max(0, initialIndex)}
            open
            onClose={() => setActive(null)}
          />
        </Suspense>
      )}
    </figure>
  );
}
