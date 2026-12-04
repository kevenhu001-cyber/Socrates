import { Button as UiButton } from '../../ui/Button';
import { defineComponent } from '@openuidev/react-lang';
import { useEffect, useState } from 'react';
import { z } from 'zod/v4';
import { useRemoteLabels } from './remoteLabels';
import { useRemoteImages, type SearchImageResult } from './remoteImages';
import { useImageLoadState } from '../useImageLoadState';
import { SourceAvatar } from '../../sources/SourceAvatar';
import { radius, radiusSchema, webUrl } from './style';

function SearchImageFrame({
  image,
  term,
  aspectRatio,
  rounding,
  fit,
  loading,
  loadingLabel,
  failedLabel,
  retryLabel,
  onImageError,
  onRetry,
}: {
  image?: SearchImageResult;
  term: string;
  aspectRatio: number;
  rounding: unknown;
  fit: string;
  loading: boolean;
  loadingLabel: string;
  failedLabel: string;
  retryLabel: string;
  onImageError(src: string): void;
  onRetry(): void;
}) {
  const { status, imageProps } = useImageLoadState(image?.url ?? null);
  useEffect(() => {
    if (image && status === 'failed') onImageError(image.url);
  }, [image, status, onImageError]);
  const pending = loading || Boolean(image && status !== 'loaded');
  return (
    <div
      className="iui-search-image-frame"
      aria-busy={pending || undefined}
      style={{
        aspectRatio: Math.min(4, Math.max(0.5, aspectRatio)),
        borderRadius: radius(rounding),
      }}
    >
      {image && status !== 'failed' ? (
        <img
          key={image.url}
          src={image.url}
          alt={image.title || term}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          style={{ objectFit: fit === 'contain' ? 'contain' : 'cover' }}
          {...imageProps}
        />
      ) : null}
      {pending || !image ? (
        <div className="iui-media-status" role="status">
          {pending ? loadingLabel : failedLabel}
          {!pending ? (
            <UiButton type="button" className="iui-button iui-button-outline" onClick={onRetry}>
              {retryLabel}
            </UiButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SearchImageCaption({
  image,
  images,
  index,
  labels,
  onPrevious,
  onNext,
}: {
  image?: SearchImageResult;
  images: SearchImageResult[];
  index: number;
  labels: ReturnType<typeof useRemoteLabels>;
  onPrevious(): void;
  onNext(): void;
}) {
  if (!image) return <figcaption className="iui-search-image-caption" aria-hidden="true" />;
  return (
    <figcaption className="iui-search-image-caption">
      <a
        href={webUrl(image.sourceUrl)!}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${labels.imageSource}: ${image.title}`}
      >
        <SourceAvatar
          url={image.sourceUrl}
          host={new URL(image.sourceUrl).hostname}
          className="iui-search-image-site"
        />
        {image.title || labels.imageSource}
      </a>
      {image.author || image.license ? (
        <span>{[image.author, image.license].filter(Boolean).join(' · ')}</span>
      ) : null}
      {images.length > 1 ? (
        <span className="iui-image-pager">
          <UiButton
            type="button"
            className="iui-button iui-button-sm"
            aria-label={labels.previousImage}
            onClick={onPrevious}
          >
            ‹
          </UiButton>
          <span>
            {index + 1} / {images.length}
          </span>
          <UiButton
            type="button"
            className="iui-button iui-button-sm"
            aria-label={labels.nextImage}
            onClick={onNext}
          >
            ›
          </UiButton>
        </span>
      ) : null}
    </figcaption>
  );
}

function SearchPhoto({
  query,
  aspectRatio = 1.5,
  radius: rounding = 'lg',
  fit = 'cover',
}: {
  query: string;
  aspectRatio?: number;
  radius?: unknown;
  fit?: string;
}) {
  const labels = useRemoteLabels();
  const term = query.trim().replace(/\s+/g, ' ');
  const result = useRemoteImages(term);
  const [choice, setChoice] = useState({ query: term, index: 0 });
  const [failures, setFailures] = useState<{ query: string; urls: string[] }>({
    query: term,
    urls: [],
  });
  const failed = failures.query === term ? failures.urls : [];
  const images = result.images.filter((item) => !failed.includes(item.url));
  const index = choice.query === term ? choice.index % Math.max(1, images.length) : 0;
  const image = images[index];
  const change = (offset: number) =>
    setChoice({ query: term, index: (index + offset + images.length) % images.length });
  return (
    <figure className="iui-search-image">
      <SearchImageFrame
        image={image}
        term={term}
        aspectRatio={aspectRatio}
        rounding={rounding}
        fit={fit}
        loading={result.loading}
        loadingLabel={labels.imageLoading}
        failedLabel={labels.imageFailed}
        retryLabel={labels.retry}
        onImageError={(src) =>
          setFailures((previous) => {
            const urls = previous.query === term ? previous.urls : [];
            return urls.includes(src) ? previous : { query: term, urls: [...urls, src] };
          })
        }
        onRetry={() => {
          setFailures({ query: term, urls: [] });
          result.retry();
        }}
      />
      <SearchImageCaption
        image={image}
        images={images}
        index={index}
        labels={labels}
        onPrevious={() => change(-1)}
        onNext={() => change(1)}
      />
    </figure>
  );
}

export const SearchImage = defineComponent({
  name: 'SearchImage',
  props: z.object({
    query: z.string(),
    aspectRatio: z.number().optional(),
    radius: radiusSchema.optional(),
    fit: z.enum(['cover', 'contain']).optional(),
  }),
  description:
    'Find real photographs by a precise subject and city. Results are resolved on the server and include source links. Do not invent image URLs.',
  component: function SearchImageView({ props }) {
    return <SearchPhoto {...props} />;
  },
});
