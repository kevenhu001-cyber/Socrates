import { Anchor, Button, Group, NativeSelect, Stack, Text } from '@mantine/core';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useStateField, type ComponentRenderProps } from '@openuidev/react-lang';
import { lazy, Suspense, useEffect, useId, useState } from 'react';
import { api } from '../../../../lib/api';
import { useLanguage } from '../../../../lib/language';
import { radius } from './vendor/style';
import { FigureStatus } from '../../viz/FigureCard';
import { isRecord } from '../runtime';
import styles from '../../chat.module.css';
import type { Coordinates, Place } from './mapTypes';

const StreetMap = lazy(() => import('./streetMap'));
const base = '/api/v2/intelligent-ui';
const queryText = (value: unknown) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
const options = { staleTime: 300_000, retry: false };

function useDebounced<T>(value: T) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function webUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

interface SearchImage {
  url: string;
  sourceUrl: string;
  title: string;
  author?: string;
  license?: string;
}

export function SearchImageView({ props }: ComponentRenderProps) {
  const t = useLanguage();
  const term = useDebounced(queryText(props.query));
  const [selection, setSelection] = useState({ term, index: 0 });
  const query = useQuery({
    ...options,
    queryKey: ['openui-images', term],
    enabled: term.length >= 2,
    queryFn: ({ signal }) =>
      api<{ images: SearchImage[] }>(`${base}/images?q=${encodeURIComponent(term)}`, { signal }),
  });
  const images = (query.data?.images ?? [])
    .filter(({ url, sourceUrl }) => url.startsWith(`${base}/image?`) && webUrl(sourceUrl))
    .slice(0, 8);
  const index = selection.term === term ? Math.min(selection.index, images.length - 1) : 0;
  const image = images[index];
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [image?.url]);
  if (term.length < 2) return null;
  if (query.isPending)
    return <FigureStatus>{t({ en: 'Finding images…', zh: '正在查找图片…' })}</FigureStatus>;
  if (!image)
    return (
      <Group gap={6}>
        <Text size="sm" c="dimmed">
          {query.isError
            ? t({ en: 'Images could not be loaded.', zh: '无法加载图片。' })
            : t({ en: 'No matching images.', zh: '没有匹配的图片。' })}
        </Text>
        {query.isError && (
          <Button size="compact-sm" variant="default" onClick={() => void query.refetch()}>
            {t({ en: 'Retry', zh: '重试' })}
          </Button>
        )}
      </Group>
    );
  const ratio =
    typeof props.aspectRatio === 'number'
      ? Math.max(0.5, Math.min(3, props.aspectRatio))
      : undefined;
  return (
    <figure className={styles.openUiImage}>
      {failed ? (
        <Group gap={6}>
          <Text size="sm" c="dimmed">
            {t({ en: 'This image could not be loaded.', zh: '无法加载这张图片。' })}
          </Text>
          <Button size="compact-sm" variant="default" onClick={() => setFailed(false)}>
            {t({ en: 'Retry', zh: '重试' })}
          </Button>
        </Group>
      ) : (
        <img
          src={image.url}
          alt={image.title || term}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={{
            aspectRatio: ratio,
            objectFit: props.fit === 'contain' ? 'contain' : 'cover',
            borderRadius: radius(props.rounding),
          }}
        />
      )}
      <Group component="figcaption" justify="space-between" gap={6}>
        <Anchor
          href={webUrl(image.sourceUrl) ?? undefined}
          target="_blank"
          rel="noopener noreferrer"
          size="xs"
        >
          {[image.title || t({ en: 'Image source', zh: '图片来源' }), image.author, image.license]
            .filter(Boolean)
            .join(' · ')}
        </Anchor>
        {images.length > 1 && (
          <Group gap={4}>
            <Button
              size="compact-xs"
              variant="default"
              disabled={index === 0}
              onClick={() => setSelection({ term, index: index - 1 })}
            >
              {t({ en: 'Previous image', zh: '上一张' })}
            </Button>
            <Text size="xs" aria-live="polite">
              {index + 1} / {images.length}
            </Text>
            <Button
              size="compact-xs"
              variant="default"
              disabled={index === images.length - 1}
              onClick={() => setSelection({ term, index: index + 1 })}
            >
              {t({ en: 'Next image', zh: '下一张' })}
            </Button>
          </Group>
        )}
      </Group>
    </figure>
  );
}

function coordinates(lng: unknown, lat: unknown): Coordinates | undefined {
  return typeof lng === 'number' &&
    typeof lat === 'number' &&
    Math.abs(lng) <= 180 &&
    Math.abs(lat) <= 90
    ? [lng, lat]
    : undefined;
}

function markerRecords(value: unknown) {
  return (Array.isArray(value) ? value.flat(1) : [])
    .flatMap((entry): Record<string, unknown>[] =>
      isRecord(entry) && entry.typeName === 'MapMarker' && !entry.partial && isRecord(entry.props)
        ? [entry.props]
        : [],
    )
    .slice(0, 12);
}

export function MapView({ props, statementId }: ComponentRenderProps) {
  const t = useLanguage();
  const id = useId();
  const selection = useStateField(statementId ?? id, props.selected);
  const selected = typeof selection.value === 'string' ? selection.value : '';
  const records = markerRecords(props.markers);
  const queryKey = useDebounced(
    JSON.stringify(
      records.map((marker) =>
        coordinates(marker.lng, marker.lat)
          ? ''
          : queryText(marker.place) || queryText(marker.label),
      ),
    ),
  );
  const terms = JSON.parse(queryKey) as string[];
  const distinct = [...new Set(terms.filter((term) => term.length >= 2))];
  const matches = useQueries({
    queries: distinct.map((term) => ({
      ...options,
      queryKey: ['openui-place', term],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api<{ places: Array<{ lng: number; lat: number; sourceUrl: string }> }>(
          `${base}/places?q=${encodeURIComponent(term)}`,
          { signal },
        ),
    })),
  });
  const places = records.flatMap((marker, index): Place[] => {
    const label = queryText(marker.label);
    if (!label) return [];
    const direct = coordinates(marker.lng, marker.lat);
    const expected = queryText(marker.place) || label;
    const match =
      terms[index] === expected
        ? matches[distinct.indexOf(expected)]?.data?.places.find((entry) =>
            coordinates(entry.lng, entry.lat),
          )
        : undefined;
    const point = direct ?? coordinates(match?.lng, match?.lat);
    return point
      ? [
          {
            id: `${index}:${label}`,
            label,
            category: queryText(marker.category),
            coordinates: point,
            sourceUrl: webUrl(match?.sourceUrl) ?? undefined,
          },
        ]
      : [];
  });
  const groups = [...new Set(places.map((place) => place.category).filter(Boolean))];
  const [group, setGroup] = useState('');
  const visible = groups.includes(group)
    ? places.filter((place) => place.category === group)
    : places;
  const currentRoute = visible.map((place) => place.coordinates.join(',')).join(';');
  const routeKey = useDebounced(currentRoute);
  const route = useQuery({
    ...options,
    queryKey: ['openui-route', routeKey],
    enabled: props.route === true && routeKey.includes(';'),
    queryFn: ({ signal }) =>
      api<{ points: Coordinates[]; profile: string; distance?: number; duration?: number }>(
        `${base}/route?coords=${encodeURIComponent(routeKey)}`,
        { signal },
      ),
  });
  const activeRoute =
    routeKey === currentRoute && route.data?.profile === 'driving' ? route.data.points : undefined;
  const select = (place: Place) => selection.setValue(place.label);
  if (!records.length) return null;
  return (
    <Stack gap={8}>
      {groups.length > 1 && (
        <NativeSelect
          size="xs"
          value={groups.includes(group) ? group : ''}
          aria-label={t({ en: 'Filter places', zh: '筛选地点' })}
          data={[{ value: '', label: t({ en: 'All places', zh: '所有地点' }) }, ...groups]}
          onChange={(event) => setGroup(event.currentTarget.value)}
        />
      )}
      {visible.length > 0 && (
        <Suspense
          fallback={<FigureStatus>{t({ en: 'Loading map…', zh: '正在加载地图…' })}</FigureStatus>}
        >
          <StreetMap
            places={visible}
            route={activeRoute}
            selected={selected}
            onSelect={select}
            height={typeof props.height === 'number' ? props.height : undefined}
          />
        </Suspense>
      )}
      {places.length < records.length && (
        <Text size="xs" c="dimmed">
          {matches.some((entry) => entry.isFetching)
            ? t({ en: 'Locating places…', zh: '正在定位地点…' })
            : t({ en: 'Some places could not be located.', zh: '部分地点无法定位。' })}
        </Text>
      )}
      <Group gap={6}>
        {visible.map((place) => (
          <Button
            key={place.id}
            size="compact-sm"
            variant={selected === place.label ? 'filled' : 'default'}
            aria-pressed={selected === place.label}
            onClick={() => select(place)}
          >
            {place.label}
          </Button>
        ))}
      </Group>
      {visible
        .filter((place) => place.sourceUrl && place.label === selected)
        .map((place) => (
          <Anchor
            key={place.id}
            href={place.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            size="xs"
          >
            {t({ en: 'Place source', zh: '地点来源' })}
          </Anchor>
        ))}
      {props.route === true && visible.length > 1 && (
        <Text size="xs" c="dimmed">
          {activeRoute
            ? [
                t({ en: 'Driving route overview', zh: '驾车路线概览' }),
                typeof route.data?.distance === 'number'
                  ? `${(route.data.distance / 1000).toFixed(route.data.distance >= 10_000 ? 0 : 1)} km`
                  : '',
                typeof route.data?.duration === 'number'
                  ? `${Math.max(1, Math.round(route.data.duration / 60))} min`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : route.isError
              ? t({ en: 'Street routing is unavailable.', zh: '暂时无法获取驾车路线。' })
              : t({ en: 'Finding the street route…', zh: '正在查找驾车路线…' })}
        </Text>
      )}
    </Stack>
  );
}
