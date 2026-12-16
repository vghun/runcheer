'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import './route-map-3d.css';
import { cumulativeDistancesMeters, haversineMeters, pointAtDistance, type KmMark, type LatLon } from '@runcheer/geo-core';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CSSProperties } from 'react';

// OpenFreeMap base map (its style carries the OpenMapTiles + OpenStreetMap attribution, shown by MapLibre).
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
// Terrain: AWS Open Data "Terrain Tiles" (Terrarium encoding, free, no account). Only drawn as relief, never
// used as a figure. Attribution per https://github.com/tilezen/joerd/blob/master/docs/attribution.md
const DEM_TILES = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const DEM_ATTRIBUTION =
  '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Địa hình: Terrain Tiles (SRTM, GMTED2010, ETOPO1, USGS 3DEP…)</a>';
/** Hills drawn 1.6× taller than life so a city race still shows its slopes. Visual only. */
export const TERRAIN_EXAGGERATION = 1.6;
const FLY_SECONDS = 28;

export interface Checkpoint3D {
  name: string;
  lat: number;
  lon: number;
  type?: string;
  /** CONFIRMED (Runner tapped it) is drawn filled; the rest hollow. */
  confirmed?: boolean;
}

interface Props {
  points: readonly LatLon[];
  checkpoints?: readonly Checkpoint3D[];
  /** The Runner: matched onto the route (ESTIMATED, red dot) and the raw GPS reading (GPS, diamond). */
  runner?: { matched?: LatLon; raw?: LatLon };
  /** A finished run: the covered part of the route and a mark at each km with its pace (ESTIMATED, geo-core `runMap`). */
  run?: { done: readonly LatLon[]; marks: readonly KmMark[]; skipped?: ReadonlyArray<{ line: readonly LatLon[]; label: string }> };
  /** A race's planned route, drawn grey under the path actually run (a run imported from a watch file). */
  plannedRoute?: readonly LatLon[];
  /** Fill the window (the page embedded in the app) instead of the usual map box. */
  fullScreen?: boolean;
  /** Laid over the bottom of the map (the elevation profile). */
  overlay?: ReactNode;
  /** Pixels at the bottom covered by the overlay: the route is framed above them. */
  bottomInset?: number;
  /** Pixels at the top covered by the app's own buttons (and the phone's status bar): the tools sit below them. */
  topInset?: number;
  onReady?: () => void;
  onError?: (message: string) => void;
}

function bearing(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * toRad) * Math.cos(b.lat * toRad);
  const x = Math.cos(a.lat * toRad) * Math.sin(b.lat * toRad) - Math.sin(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.cos((b.lon - a.lon) * toRad);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

function el(className: string, text = '', title = ''): HTMLElement {
  const e = document.createElement('div');
  e.className = className;
  e.textContent = text;
  if (title) e.title = title;
  return e;
}

/** MapLibre GL JS with 3D terrain: the route draped on the hills, start/finish, checkpoints and the Runner. */
export function RouteMap3D({ points, checkpoints = [], runner, run, plannedRoute, fullScreen, overlay, bottomInset = 0, topInset = 0, onReady, onError }: Props) {
  const insetRef = useRef(bottomInset);
  insetRef.current = bottomInset;
  const topRef = useRef(topInset);
  topRef.current = topInset;
  const pad = () => ({ top: 60 + topRef.current, left: 50, right: 50, bottom: 50 + insetRef.current });
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const routeRef = useRef<Array<LatLon & { distanceMeters: number }>>([]);
  const flyRef = useRef<number | null>(null);
  const markers = useRef<{ fly?: Marker; matched?: Marker; raw?: Marker; cps: Marker[]; kms: Marker[] }>({ cps: [], kms: [] });
  const cbRef = useRef({ onReady, onError });
  cbRef.current = { onReady, onError };
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [flying, setFlying] = useState(false);
  // The spectator page polls every few seconds and gets new arrays each time: rebuild only when the route changes.
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const plannedRef = useRef(plannedRoute);
  plannedRef.current = plannedRoute;
  const routeKey = points.length < 2 ? '' : `${points.length}:${points[0]!.lat},${points[0]!.lon}:${points[points.length - 1]!.lat},${points[points.length - 1]!.lon}`;
  const checkpointKey = useMemo(() => JSON.stringify(checkpoints), [checkpoints]);

  // The map is built once per route; markers for checkpoints and the Runner update on their own.
  useEffect(() => {
    const points = pointsRef.current;
    if (points.length < 2 || !ref.current) return;
    let cancelled = false;
    setStatus('loading');
    void (async () => {
      const maplibregl = await import('maplibre-gl');
      if (cancelled || !ref.current) return;
      maplibregl.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`);
      const dist = cumulativeDistancesMeters(points);
      routeRef.current = points.map((p, i) => ({ lat: p.lat, lon: p.lon, distanceMeters: dist[i]! }));
      const bounds = new maplibregl.LngLatBounds();
      for (const p of points) bounds.extend([p.lon, p.lat]);
      const planned = plannedRef.current && plannedRef.current.length >= 2 ? plannedRef.current : undefined;
      for (const p of planned ?? []) bounds.extend([p.lon, p.lat]);

      const map = new maplibregl.Map({
        container: ref.current,
        style: STYLE,
        bounds,
        fitBoundsOptions: { padding: pad() },
        pitch: 60,
        maxPitch: 80,
        attributionControl: { compact: true },
        // In a page that scrolls, one finger scrolls the page and two move the map.
        cooperativeGestures: !fullScreen,
      });
      mapRef.current = map;
      if (!fullScreen) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
      map.on('error', (e) => cbRef.current.onError?.(String(e.error?.message ?? 'map error')));
      map.on('load', () => {
        map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: DEM_ATTRIBUTION });
        map.addSource('dem-shade', { type: 'raster-dem', tiles: [DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
        map.setTerrain({ source: 'dem', exaggeration: TERRAIN_EXAGGERATION });
        map.setSky({ 'sky-color': '#dfe7ee', 'horizon-color': '#f2f1ec', 'fog-color': '#f2f1ec', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 });
        const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
        map.addLayer({ id: 'shade', type: 'hillshade', source: 'dem-shade', paint: { 'hillshade-shadow-color': '#0d0d0d', 'hillshade-highlight-color': '#ffffff', 'hillshade-exaggeration': 0.45 } }, firstSymbol);
        if (planned) {
          map.addSource('planned', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: planned.map((p) => [p.lon, p.lat]) } } });
          map.addLayer({ id: 'planned-line', type: 'line', source: 'planned', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#8f8e88', 'line-opacity': 0.75, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 16, 14] } });
        }
        map.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map((p) => [p.lon, p.lat]) } } });
        map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 11] } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#121314', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 6] } });

        const first = points[0]!;
        const last = points[points.length - 1]!;
        const loop = haversineMeters(first, last) < 60;
        new maplibregl.Marker({ element: el('r3-pin start', loop ? 'XP/ĐÍCH' : 'XUẤT PHÁT', 'Xuất phát') }).setLngLat([first.lon, first.lat]).addTo(map);
        if (!loop) new maplibregl.Marker({ element: el('r3-pin finish', 'ĐÍCH', 'Về đích') }).setLngLat([last.lon, last.lat]).addTo(map);
        markers.current.fly = new maplibregl.Marker({ element: el('r3-dot') });
        setStatus('ready');
        cbRef.current.onReady?.();
      });
    })().catch((e: unknown) => {
      setStatus('error');
      cbRef.current.onError?.(e instanceof Error ? e.message : 'map error');
    });
    return () => {
      cancelled = true;
      if (flyRef.current !== null) cancelAnimationFrame(flyRef.current);
      flyRef.current = null;
      markers.current = { cps: [], kms: [] };
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [routeKey, fullScreen, plannedRoute?.length]);

  // Checkpoints: filled when CONFIRMED, hollow otherwise (same code as the 2D map and the source tags).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    void import('maplibre-gl').then(({ Marker }) => {
      for (const m of markers.current.cps) m.remove();
      markers.current.cps = checkpoints
        .filter((c) => c.type !== 'START' && c.type !== 'FINISH')
        .map((c) => new Marker({ element: el(`r3-pin cp${c.confirmed ? ' done' : ''}`, c.confirmed ? '✓' : '', c.name) }).setLngLat([c.lon, c.lat]).addTo(map));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkpointKey, status]);

  // A finished run: covered part of the route in the accent colour, and the km marks with their pace.
  const runKey = useMemo(() => (run ? JSON.stringify([run.done.length, run.done.at(-1), run.marks, run.skipped?.map((x) => [x.line.length, x.label])]) : ''), [run]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    void import('maplibre-gl').then(({ Marker }) => {
      for (const m of markers.current.kms) m.remove();
      markers.current.kms = [];
      const data = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: (run?.done ?? []).map((p) => [p.lon, p.lat]) } };
      const source = map.getSource('done') as { setData?: (d: unknown) => void } | undefined;
      if (source?.setData) source.setData(data);
      else if (run && run.done.length >= 2) {
        map.addSource('done', { type: 'geojson', data });
        map.addLayer({ id: 'done-line', type: 'line', source: 'done', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#cdf23f', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 8] } });
      }
      // Parts of the route not run (turned back early, left the route): dashed red over the covered part.
      const skipped = (Array.isArray(run?.skipped) ? (run.skipped as NonNullable<NonNullable<Props['run']>['skipped']>) : []).filter((x) => Array.isArray(x.line) && x.line.length >= 2);
      const skippedData = {
        type: 'FeatureCollection' as const,
        features: skipped.map((x) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: x.line.map((p) => [p.lon, p.lat]) } })),
      };
      const skippedSource = map.getSource('skipped') as { setData?: (d: unknown) => void } | undefined;
      if (skippedSource?.setData) skippedSource.setData(skippedData);
      else if (skipped.length) {
        map.addSource('skipped', { type: 'geojson', data: skippedData });
        map.addLayer({ id: 'skipped-casing', type: 'line', source: 'skipped', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 9] } });
        map.addLayer({ id: 'skipped-line', type: 'line', source: 'skipped', layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint: { 'line-color': '#e0383e', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3.5, 16, 7], 'line-dasharray': [1.4, 1.1] } });
      }
      markers.current.kms = [
        ...(run?.marks ?? []).map((k) =>
          new Marker({ element: el(`r3-km ${k.tone.toLowerCase()}`, k.label.replace('Km ', '').replace(' · không đủ dữ liệu', ' · ?').replace(' · có đoạn bỏ qua', ' · bỏ qua'), k.label) }).setLngLat([k.lon, k.lat]).addTo(map),
        ),
        ...skipped.map((x) => {
          const mid = x.line[Math.floor(x.line.length / 2)]!;
          return new Marker({ element: el('r3-skip', x.label, `${x.label}: phần tuyến không chạy qua (ước tính từ tiến độ)`) }).setLngLat([mid.lon, mid.lat]).addTo(map);
        }),
      ];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey, status]);

  // The Runner, when there is one.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    void import('maplibre-gl').then(({ Marker }) => {
      const place = (key: 'matched' | 'raw', where: LatLon | undefined, cls: string, title: string) => {
        if (!where) {
          markers.current[key]?.remove();
          markers.current[key] = undefined;
          return;
        }
        markers.current[key] ??= new Marker({ element: el(cls, '', title) });
        markers.current[key]!.setLngLat([where.lon, where.lat]).addTo(map);
      };
      place('raw', runner?.raw, 'r3-raw', 'Vị trí GPS thô');
      place('matched', runner?.matched, 'r3-runner', 'Vị trí đã khớp tuyến (ước tính)');
    });
  }, [runner?.matched?.lat, runner?.matched?.lon, runner?.raw?.lat, runner?.raw?.lon, status]);

  function stopFly() {
    if (flyRef.current !== null) cancelAnimationFrame(flyRef.current);
    flyRef.current = null;
    markers.current.fly?.remove();
    setFlying(false);
  }

  function overview() {
    stopFly();
    const map = mapRef.current;
    if (!map) return;
    void import('maplibre-gl').then(({ LngLatBounds }) => {
      const b = new LngLatBounds();
      for (const p of points) b.extend([p.lon, p.lat]);
      map.fitBounds(b, { padding: pad(), pitch: 60, bearing: 0, duration: 1200 });
    });
  }

  function follow() {
    stopFly();
    const at = runner?.matched ?? runner?.raw;
    if (!at) return;
    mapRef.current?.easeTo({ center: [at.lon, at.lat], zoom: 15, pitch: 62, duration: 1200, offset: [0, -insetRef.current / 2] });
  }

  /** Camera follows the route from start to finish (a preview; the moving dot is not the Runner). */
  function fly() {
    const map = mapRef.current;
    const route = routeRef.current;
    if (!map || route.length < 2) return;
    if (flying) return stopFly();
    const total = route[route.length - 1]!.distanceMeters;
    const ahead = Math.min(400, total / 10);
    setFlying(true);
    let smoothBearing = map.getBearing();
    markers.current.fly?.setLngLat([route[0]!.lon, route[0]!.lat]).addTo(map);
    map.easeTo({ center: [route[0]!.lon, route[0]!.lat], zoom: 14.3, pitch: 66, duration: 1200 });
    let t0 = 0;
    const step = (now: number) => {
      t0 ||= now;
      const k = Math.min(1, (now - t0) / (FLY_SECONDS * 1000));
      const at = pointAtDistance(route, k * total);
      const look = pointAtDistance(route, Math.min(total, k * total + ahead));
      if (at && look) {
        const diff = ((bearing(at, look) - smoothBearing + 540) % 360) - 180;
        smoothBearing += diff * 0.06;
        map.jumpTo({ center: [at.lon, at.lat], bearing: smoothBearing, pitch: 66, zoom: 14.3 });
        markers.current.fly?.setLngLat([at.lon, at.lat]);
      }
      if (k < 1) flyRef.current = requestAnimationFrame(step);
      else stopFly();
    };
    window.setTimeout(() => {
      if (mapRef.current === map) flyRef.current = requestAnimationFrame(step);
    }, 1200);
  }

  const hasRunner = Boolean(runner?.matched ?? runner?.raw);

  const note = <div className="r3-note">Địa hình 3D minh hoạ, phóng đại {String(TERRAIN_EXAGGERATION).replace('.', ',')}×</div>;
  return (
    <>
    <div className={`r3-root${fullScreen ? ' full' : ''}${overlay ? ' has-overlay' : ''}`} style={topInset ? ({ '--r3-top': `${topInset}px` } as CSSProperties) : undefined}>
      <div ref={ref} className="r3-map" />
      {status !== 'ready' ? (
        <div className="r3-status">{status === 'error' ? 'Không tải được bản đồ. Kiểm tra mạng.' : 'Đang dựng địa hình 3D…'}</div>
      ) : (
        <div className="r3-tools">
          <button type="button" onClick={fly} className={flying ? 'on' : ''}>{flying ? 'Dừng' : 'Bay dọc tuyến'}</button>
          {hasRunner ? (
            <button type="button" onClick={follow} className="alt">Tới vị trí</button>
          ) : null}
          <button type="button" onClick={overview} className="alt">Toàn tuyến</button>
        </div>
      )}
      {fullScreen ? note : null}
      {overlay}
    </div>
    {fullScreen ? null : note}
    </>
  );
}
