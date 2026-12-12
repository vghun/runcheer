'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import './route-3d.css';
import { cumulativeDistancesMeters, haversineMeters, pointAtDistance, type LatLon } from '@runcheer/geo-core';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';

/** What the app sends. Elevation figures are not drawn here: D+/D- stay in the app, from the GPX (ROUTE). */
export interface Route3DInput {
  points: LatLon[];
  checkpoints?: Array<{ name: string; lat: number; lon: number; type?: string }>;
}

declare global {
  interface Window {
    __RUNCHEER_ROUTE__?: Route3DInput;
    ReactNativeWebView?: { postMessage: (data: string) => void };
  }
}

// OpenFreeMap base map (its style carries the OpenMapTiles + OpenStreetMap attribution, shown by MapLibre).
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
// Terrain: AWS Open Data "Terrain Tiles" (Terrarium encoding, free, no account). Only drawn as relief, never
// used as a figure. Attribution per https://github.com/tilezen/joerd/blob/master/docs/attribution.md
const DEM_TILES = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const DEM_ATTRIBUTION =
  '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Địa hình: Terrain Tiles (SRTM, GMTED2010, ETOPO1, USGS 3DEP…)</a>';
/** Hills drawn 1.6× taller than life so a city race still shows its slopes. Visual only. */
const EXAGGERATION = 1.6;
const FLY_SECONDS = 28;

const tell = (msg: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg));

function bearing(a: LatLon, b: LatLon): number {
  const toRad = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * toRad) * Math.cos(b.lat * toRad);
  const x = Math.cos(a.lat * toRad) * Math.sin(b.lat * toRad) - Math.sin(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.cos((b.lon - a.lon) * toRad);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

function pin(text: string, kind: 'start' | 'finish' | 'cp', title: string): HTMLElement {
  const el = document.createElement('div');
  el.className = `r3-pin ${kind}`;
  el.textContent = text;
  el.title = title;
  return el;
}

export function Route3D() {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const routeRef = useRef<Array<LatLon & { distanceMeters: number }>>([]);
  const flyRef = useRef<number | null>(null);
  const dotRef = useRef<Marker | null>(null);
  const [input, setInput] = useState<Route3DInput | undefined>();
  const [status, setStatus] = useState<'waiting' | 'loading' | 'ready' | 'error'>('waiting');
  const [flying, setFlying] = useState(false);

  // The route comes from the app: injected before load, or posted later.
  useEffect(() => {
    if (window.__RUNCHEER_ROUTE__) setInput(window.__RUNCHEER_ROUTE__);
    const onMessage = (e: MessageEvent) => {
      try {
        const data = typeof e.data === 'string' ? (JSON.parse(e.data) as { route?: Route3DInput }) : (e.data as { route?: Route3DInput });
        if (data?.route?.points?.length) setInput(data.route);
      } catch {
        /* not ours */
      }
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('message', onMessage as EventListener); // Android WebView
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('message', onMessage as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!input || input.points.length < 2 || !ref.current) return;
    let cancelled = false;
    setStatus('loading');
    void (async () => {
      const maplibregl = await import('maplibre-gl');
      if (cancelled || !ref.current) return;
      maplibregl.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`);
      const pts = input.points;
      const dist = cumulativeDistancesMeters(pts);
      routeRef.current = pts.map((p, i) => ({ ...p, distanceMeters: dist[i]! }));
      const bounds = new maplibregl.LngLatBounds();
      for (const p of pts) bounds.extend([p.lon, p.lat]);

      const map = new maplibregl.Map({
        container: ref.current,
        style: STYLE,
        bounds,
        fitBoundsOptions: { padding: 50 },
        pitch: 60,
        maxPitch: 80,
        attributionControl: { compact: true },
      });
      mapRef.current = map;
      map.on('error', (e) => tell({ type: 'error', message: String(e.error?.message ?? 'map error') }));
      map.on('load', () => {
        map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 15, attribution: DEM_ATTRIBUTION });
        map.addSource('dem-shade', { type: 'raster-dem', tiles: [DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
        map.setTerrain({ source: 'dem', exaggeration: EXAGGERATION });
        map.setSky({ 'sky-color': '#dfe7ee', 'horizon-color': '#f4f4f2', 'fog-color': '#f4f4f2', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 });
        const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
        map.addLayer({ id: 'shade', type: 'hillshade', source: 'dem-shade', paint: { 'hillshade-shadow-color': '#0d0d0d', 'hillshade-highlight-color': '#ffffff', 'hillshade-exaggeration': 0.45 } }, firstSymbol);
        map.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) } } });
        map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 11] } });
        map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#e3261c', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 6] } });

        const first = pts[0]!;
        const last = pts[pts.length - 1]!;
        const loop = haversineMeters(first, last) < 60;
        new maplibregl.Marker({ element: pin(loop ? 'XP/ĐÍCH' : 'XUẤT PHÁT', 'start', 'Xuất phát') }).setLngLat([first.lon, first.lat]).addTo(map);
        if (!loop) new maplibregl.Marker({ element: pin('ĐÍCH', 'finish', 'Về đích') }).setLngLat([last.lon, last.lat]).addTo(map);
        for (const c of input.checkpoints ?? []) {
          if (c.type === 'START' || c.type === 'FINISH') continue;
          new maplibregl.Marker({ element: pin('●', 'cp', c.name) }).setLngLat([c.lon, c.lat]).addTo(map);
        }
        const dot = document.createElement('div');
        dot.className = 'r3-dot';
        dotRef.current = new maplibregl.Marker({ element: dot }).setLngLat([first.lon, first.lat]);
        setStatus('ready');
        tell({ type: 'ready' });
      });
    })().catch((e: unknown) => {
      setStatus('error');
      tell({ type: 'error', message: e instanceof Error ? e.message : 'map error' });
    });
    return () => {
      cancelled = true;
      if (flyRef.current !== null) cancelAnimationFrame(flyRef.current);
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [input]);

  function overview() {
    stopFly();
    const map = mapRef.current;
    if (!map || !input) return;
    void import('maplibre-gl').then(({ LngLatBounds }) => {
      const b = new LngLatBounds();
      for (const p of input.points) b.extend([p.lon, p.lat]);
      map.fitBounds(b, { padding: 50, pitch: 60, bearing: 0, duration: 1200 });
    });
  }

  function stopFly() {
    if (flyRef.current !== null) cancelAnimationFrame(flyRef.current);
    flyRef.current = null;
    dotRef.current?.remove();
    setFlying(false);
  }

  /** Camera follows the route from start to finish (a preview; the dot is not the Runner). */
  function fly() {
    const map = mapRef.current;
    const route = routeRef.current;
    if (!map || route.length < 2) return;
    if (flying) return stopFly();
    const total = route[route.length - 1]!.distanceMeters;
    const ahead = Math.min(400, total / 10);
    const t0 = performance.now();
    setFlying(true);
    let smoothBearing = map.getBearing();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / (FLY_SECONDS * 1000));
      const at = pointAtDistance(route, k * total);
      const look = pointAtDistance(route, Math.min(total, k * total + ahead));
      if (at && look) {
        const target = bearing(at, look);
        const diff = ((target - smoothBearing + 540) % 360) - 180;
        smoothBearing += diff * 0.06;
        map.jumpTo({ center: [at.lon, at.lat], bearing: smoothBearing, pitch: 66, zoom: 14.3 });
        dotRef.current?.setLngLat([at.lon, at.lat]);
      }
      if (k < 1) flyRef.current = requestAnimationFrame(step);
      else stopFly();
    };
    dotRef.current?.setLngLat([route[0]!.lon, route[0]!.lat]).addTo(map);
    map.easeTo({ center: [route[0]!.lon, route[0]!.lat], zoom: 14.3, pitch: 66, duration: 1200 });
    window.setTimeout(() => {
      flyRef.current = requestAnimationFrame(step);
    }, 1200);
  }

  return (
    <div className="r3-root">
      <div ref={ref} className="r3-map" />
      {status !== 'ready' ? (
        <div className="r3-status">{status === 'error' ? 'Không tải được bản đồ. Kiểm tra mạng.' : status === 'waiting' ? 'Đang chờ tuyến…' : 'Đang dựng địa hình 3D…'}</div>
      ) : (
        <div className="r3-tools">
          <button type="button" onClick={fly} className={flying ? 'on' : ''}>{flying ? 'Dừng' : 'Bay dọc tuyến'}</button>
          <button type="button" onClick={overview}>Toàn tuyến</button>
        </div>
      )}
      <div className="r3-note">Địa hình 3D minh hoạ, phóng đại {String(EXAGGERATION).replace('.', ',')}×</div>
    </div>
  );
}
