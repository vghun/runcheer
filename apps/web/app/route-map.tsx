'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import { nearestPointIndex, type CheckpointView, type LatLon } from '@runcheer/geo-core';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { useEffect, useRef, type ReactNode } from 'react';

// OpenFreeMap tiles. The style carries the required OpenMapTiles + OpenStreetMap attribution,
// which MapLibre shows in its attribution control: keep that control on.
const STYLE_LIGHT = 'https://tiles.openfreemap.org/styles/positron';
const STYLE_DARK = 'https://tiles.openfreemap.org/styles/dark';
const SOURCE_ID = 'route';
const LINE_LAYER_ID = 'route-line';

const GLYPHS: Record<string, string> = {
  START: '▶',
  FINISH: '🏁',
  WATER_STATION: '💧',
  AID_STATION: '🍌',
  MEDICAL: '✚',
  CHECKPOINT: '●',
  CUSTOM: '★',
};

function checkpointElement(view: CheckpointView): HTMLElement {
  const el = document.createElement('div');
  const confirmed = view.status === 'CONFIRMED_PASSED';
  const estimated = view.status === 'ESTIMATED_PASSED';
  el.textContent = GLYPHS[view.checkpoint.type] ?? '●';
  el.title = `${view.checkpoint.name} · ${view.label}`;
  el.style.cssText = [
    'width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px;cursor:default',
    `background:${confirmed ? '#121314' : view.isNext ? '#cdf23f' : '#fff'}`,
    `color:${confirmed ? '#fff' : '#121314'}`,
    // Next: accent fill. Estimated passed: dashed (an estimate). Confirmed: filled black. Same code as the source tags.
    `border:${view.isNext ? '2px solid #121314' : estimated ? '2px dashed #6a6964' : '2px solid #121314'}`,
    `opacity:${estimated ? 0.7 : 1}`,
    'box-shadow:0 1px 4px rgba(0,0,0,.25)',
  ].join(';');
  return el;
}

interface Props {
  points: readonly LatLon[];
  /** Checkpoints with their status; each is drawn with an icon for its type. */
  checkpoints: readonly CheckpointView[];
  /** Dark map style for the spectator page. */
  dark?: boolean;
  /** The Runner: the position matched onto the route (ESTIMATED) and the raw GPS reading (GPS), drawn differently. */
  runner?: { matched?: LatLon; raw?: LatLon };
  /** Index of the point highlighted from the chart (or null). */
  highlightIndex: number | null;
  /** Called when the cursor is over the route line (index) or leaves it (null). */
  onHoverIndex: (index: number | null) => void;
  /** Laid over the bottom of the map (the elevation profile). */
  overlay?: ReactNode;
  /** Pixels at the bottom covered by the overlay: the route is framed above them. */
  bottomInset?: number;
}

function lineData(points: readonly LatLon[]) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'LineString' as const, coordinates: points.map((p) => [p.lon, p.lat]) },
  };
}

export function RouteMap({ points, checkpoints, dark, runner, highlightIndex, onHoverIndex, overlay, bottomInset = 0 }: Props) {
  const insetRef = useRef(bottomInset);
  insetRef.current = bottomInset;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<{ hover?: Marker; matched?: Marker; raw?: Marker; checkpoints: Marker[] }>({ checkpoints: [] });
  const checkpointsRef = useRef(checkpoints);
  checkpointsRef.current = checkpoints;
  const pointsRef = useRef(points);
  const onHoverRef = useRef(onHoverIndex);
  const readyRef = useRef(false);
  pointsRef.current = points;
  onHoverRef.current = onHoverIndex;

  // Draw the route (also called again when the points change).
  const draw = useRef<() => void>(() => {});
  draw.current = async () => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const { LngLatBounds, Marker } = await import('maplibre-gl');
    const pts = pointsRef.current;
    const data = lineData(pts);
    const source = map.getSource(SOURCE_ID);
    if (source && 'setData' in source) (source as { setData: (d: unknown) => void }).setData(data);
    else {
      map.addSource(SOURCE_ID, { type: 'geojson', data });
      map.addLayer({
        id: LINE_LAYER_ID,
        type: 'line',
        source: SOURCE_ID,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#121314', 'line-width': 4 },
      });
    }

    const first = pts[0];
    const last = pts[pts.length - 1];
    if (!first || !last) return;

    const bounds = new LngLatBounds([first.lon, first.lat], [first.lon, first.lat]);
    for (const p of pts) bounds.extend([p.lon, p.lat]);
    map.fitBounds(bounds, { padding: { top: 40, left: 40, right: 40, bottom: 40 + insetRef.current }, duration: 0 });
  };

  // Checkpoint markers: rebuilt whenever the list or a status changes (there are few).
  const drawCheckpoints = useRef<() => void>(() => {});
  drawCheckpoints.current = async () => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const { Marker } = await import('maplibre-gl');
    for (const m of markersRef.current.checkpoints) m.remove();
    markersRef.current.checkpoints = checkpointsRef.current.map((v) =>
      new Marker({ element: checkpointElement(v) }).setLngLat([v.checkpoint.lon, v.checkpoint.lat]).addTo(map),
    );
  };

  useEffect(() => {
    let disposed = false;
    (async () => {
      const maplibregl = await import('maplibre-gl');
      // The bundler renames the worker file and breaks it; use the copy served from /maplibre (scripts/copy-maplibre-worker.mjs).
      maplibregl.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`);
      if (disposed || !containerRef.current) return;
      // cooperativeGestures: on a phone one finger scrolls the page, two fingers move the map (no page stuck on the map).
      const map = new maplibregl.Map({ container: containerRef.current, style: dark ? STYLE_DARK : STYLE_LIGHT, center: [106.7, 10.8], zoom: 9, cooperativeGestures: true });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.on('load', () => {
        readyRef.current = true;
        void draw.current();
        void drawCheckpoints.current();
      });
      map.on('mousemove', (e) => {
        if (!map.getLayer(LINE_LAYER_ID)) return;
        const hit = map.queryRenderedFeatures(
          [
            [e.point.x - 8, e.point.y - 8],
            [e.point.x + 8, e.point.y + 8],
          ],
          { layers: [LINE_LAYER_ID] },
        );
        if (hit.length === 0) return onHoverRef.current(null);
        const i = nearestPointIndex(pointsRef.current, { lat: e.lngLat.lat, lon: e.lngLat.lng });
        onHoverRef.current(i >= 0 ? i : null);
      });
      map.on('mouseout', () => onHoverRef.current(null));
    })();
    return () => {
      disposed = true;
      readyRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    void draw.current();
  }, [points]);

  useEffect(() => {
    void drawCheckpoints.current();
  }, [checkpoints]);

  // The Runner: two different markers so the spectator can tell the raw GPS reading from the matched position.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (async () => {
      const { Marker } = await import('maplibre-gl');
      const place = (key: 'matched' | 'raw', where: LatLon | undefined, make: () => HTMLElement) => {
        if (!where) {
          markersRef.current[key]?.remove();
          markersRef.current[key] = undefined;
          return;
        }
        markersRef.current[key] ??= new Marker({ element: make() });
        markersRef.current[key]!.setLngLat([where.lon, where.lat]).addTo(map);
      };
      place('matched', runner?.matched, () => {
        const el = document.createElement('div');
        el.title = 'Vị trí đã khớp tuyến (ước tính)';
        el.style.cssText = 'width:20px;height:20px;border-radius:50%;background:#cdf23f;border:3px solid #121314;box-shadow:0 0 0 4px rgba(205,242,63,.45),0 2px 8px rgba(0,0,0,.3)';
        return el;
      });
      place('raw', runner?.raw, () => {
        const el = document.createElement('div');
        el.title = 'Vị trí GPS thô';
        el.style.cssText = 'width:12px;height:12px;transform:rotate(45deg);background:rgba(255,255,255,.6);border:2px solid #121314';
        return el;
      });
    })();
  }, [runner?.matched?.lat, runner?.matched?.lon, runner?.raw?.lat, runner?.raw?.lon]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const p = highlightIndex === null ? undefined : pointsRef.current[highlightIndex];
    if (!p) {
      markersRef.current.hover?.remove();
      markersRef.current.hover = undefined;
      return;
    }
    (async () => {
      const { Marker } = await import('maplibre-gl');
      if (!markersRef.current.hover) {
        const el = document.createElement('div');
        el.style.cssText = 'width:14px;height:14px;border-radius:50%;background:#fff;border:3px solid #0d0d0d;box-shadow:0 0 0 2px #fff';
        markersRef.current.hover = new Marker({ element: el });
      }
      markersRef.current.hover.setLngLat([p.lon, p.lat]).addTo(map);
    })();
  }, [highlightIndex]);

  const map = <div ref={containerRef} className="map" role="img" aria-label="Bản đồ tuyến chạy" />;
  if (!overlay) return map;
  return (
    <div className="map-stage">
      {map}
      {overlay}
    </div>
  );
}
