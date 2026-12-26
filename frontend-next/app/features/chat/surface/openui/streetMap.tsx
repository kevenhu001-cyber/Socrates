import { Button as HeroButton } from '@heroui/react/button';
import { Typography } from '@heroui/react/typography';

import { useResolvedAppearance } from '../../../../lib/display';

import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapInstance } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadMapLibre, vectorStyle } from './vendor/map/basemap';
import { useLanguage } from '../../../../lib/language';
import styles from '../../chat.module.css';
import type { Coordinates, Place } from './mapTypes';

export default function StreetMap({
  places,
  route,
  selected,
  onSelect,
  height,
}: {
  places: Place[];
  route?: Coordinates[];
  selected: string;
  onSelect: (place: Place) => void;
  height?: number;
}) {
  const t = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ map: MapInstance; key: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scheme = useResolvedAppearance();
  const key = scheme + '-' + attempt;
  const map = ready?.key === key ? ready.map : null;
  const select = useRef(onSelect);
  select.current = onSelect;
  const selection = useRef(selected);
  selection.current = selected;

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let active = true;
    let instance: MapInstance | undefined;
    const observer = new ResizeObserver(() => instance?.resize());
    loadMapLibre()
      .then((lib) => {
        if (!active) return;
        instance = new lib.Map({
          container: element,
          style: vectorStyle(element),
          center: [0, 0],
          zoom: 1,
          scrollZoom: false,
        });
        instance.addControl(new lib.NavigationControl({ showCompass: false }));
        instance.on('load', () => {
          if (active && instance) setReady({ map: instance, key });
        });
        instance.on('error', () => {
          if (active) setFailed(true);
        });
        observer.observe(element);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      observer.disconnect();
      instance?.remove();
    };
  }, [key]);

  const signature = JSON.stringify(places);
  useEffect(() => {
    if (!map || !map.getContainer().isConnected) return;
    const list = JSON.parse(signature) as Place[];
    let active = true;
    let cleanup: (() => void) | undefined;
    void loadMapLibre()
      .then((lib) => {
        if (!active) return;
        const pins = list.map((place, index) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = styles.openUiMapPin;
          button.textContent = String(index + 1);
          button.setAttribute('aria-label', place.label);
          button.setAttribute('aria-pressed', String(selection.current === place.label));
          button.onclick = () => select.current(place);
          return new lib.Marker({ element: button }).setLngLat(place.coordinates).addTo(map);
        });
        cleanup = () => pins.forEach((pin) => pin.remove());
        if (list.length === 1) map.jumpTo({ center: list[0].coordinates, zoom: 13 });
        else if (list.length > 1) {
          const bounds = new lib.LngLatBounds();
          list.forEach((place) => bounds.extend(place.coordinates));
          map.fitBounds(bounds, { padding: 42, maxZoom: 14, duration: 0 });
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      cleanup?.();
    };
  }, [map, signature]);

  useEffect(() => {
    for (const pin of host.current?.querySelectorAll(`.${styles.openUiMapPin}`) ?? []) {
      pin.setAttribute('aria-pressed', String(pin.getAttribute('aria-label') === selected));
    }
  }, [selected]);

  const routeSignature = JSON.stringify(route ?? []);
  useEffect(() => {
    if (!map || !map.getContainer().isConnected) return;
    const points = (JSON.parse(routeSignature) as Coordinates[]).filter(
      ([x, y]) =>
        Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90,
    );
    const data = {
      type: 'FeatureCollection' as const,
      features:
        points.length < 2
          ? []
          : [
              {
                type: 'Feature' as const,
                properties: {},
                geometry: { type: 'LineString' as const, coordinates: points },
              },
            ],
    };
    const source = map.getSource<GeoJSONSource>('driving-route');
    if (source) source.setData(data);
    else {
      map.addSource('driving-route', { type: 'geojson', data });
      map.addLayer({
        id: 'driving-route',
        source: 'driving-route',
        type: 'line',
        paint: { 'line-color': '#2878c9', 'line-width': 3 },
      });
    }
  }, [map, routeSignature]);

  return (
    <>
      <div
        ref={host}
        className={styles.openUiMap}
        aria-label={t({ en: 'Street map', zh: '街道地图' })}
        style={{ height: Math.max(200, Math.min(520, height ?? 320)) }}
      />
      {failed && (
        <Typography.Paragraph size="xs" color="muted">
          {t({
            en: 'Map tiles unavailable. Places are still selectable.',
            zh: '地图瓦片暂不可用，仍可选择地点。',
          })}{' '}
          <HeroButton
            variant="ghost"
            size="sm"
            onPress={() => {
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            {t({ en: 'Retry', zh: '重试' })}
          </HeroButton>
        </Typography.Paragraph>
      )}
    </>
  );
}
