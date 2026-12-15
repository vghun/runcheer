'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef } from 'react';

// OpenFreeMap, light. The card in the app writes the required credit (OpenMapTiles, OpenStreetMap, OpenFreeMap)
// under the picture, so the map's own control is off here and does not end up in the picture.
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
/** Proposed: a map that has not settled by then is given up (the card keeps its plain line). */
const JOB_TIMEOUT_MS = 15_000;
const INK = '#121314';
const LIME = '#cdf23f';

interface Job {
  id: string;
  /** [lon, lat], already thinned on the phone. */
  points: Array<[number, number]>;
  width: number;
  height: number;
}

const tell = (msg: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg));

const jobOf = (v: unknown): Job | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Partial<Job>;
  if (typeof o.id !== 'string' || !Array.isArray(o.points) || o.points.length < 2) return undefined;
  const points = o.points.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)));
  if (points.length < 2) return undefined;
  const width = Math.min(800, Math.max(80, Math.round(Number(o.width) || 340)));
  const height = Math.min(400, Math.max(60, Math.round(Number(o.height) || 150)));
  return { id: o.id, points, width, height };
};

type Data = Parameters<GeoJSONSource['setData']>[0];
type Geometry = { type: 'LineString'; coordinates: Array<[number, number]> } | { type: 'Point'; coordinates: [number, number] };

const feature = (geometry: Geometry, kind?: string) => ({ type: 'Feature' as const, properties: kind ? { kind } : {}, geometry });

/**
 * One map, reused for each job the app sends (`{ thumb: { id, points, width, height } }`), one after another:
 * the line in black with a white edge, a white ring at the start, a lime dot at the finish. When the map has settled
 * the picture goes back as `{ type: 'thumb', id, base64 }` (or `{ type: 'thumb-error', id }`).
 */
export function RouteThumb() {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: MapLibreMap | undefined;
    let ready: Promise<void> | undefined;
    const queue: Job[] = [];
    let running = false;
    let stopped = false;

    const setUp = async (): Promise<MapLibreMap> => {
      const maplibregl = await import('maplibre-gl');
      maplibregl.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`);
      const m = new maplibregl.Map({
        container: box.current!,
        style: STYLE,
        center: [106.7, 10.78],
        zoom: 12,
        interactive: false,
        attributionControl: false,
        pixelRatio: 2,
        canvasContextAttributes: { preserveDrawingBuffer: true },
        fadeDuration: 0,
      });
      map = m;
      ready = new Promise<void>((resolve) => m.once('load', () => resolve()));
      await ready;
      const empty = { type: 'FeatureCollection', features: [] } as Data;
      m.addSource('run', { type: 'geojson', data: empty });
      m.addLayer({ id: 'run-edge', type: 'line', source: 'run', filter: ['==', '$type', 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7.5 } });
      m.addLayer({ id: 'run-line', type: 'line', source: 'run', filter: ['==', '$type', 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': INK, 'line-width': 4 } });
      m.addLayer({
        id: 'run-ends',
        type: 'circle',
        source: 'run',
        filter: ['==', '$type', 'Point'],
        paint: {
          'circle-radius': ['match', ['get', 'kind'], 'finish', 6.5, 5.5],
          'circle-color': ['match', ['get', 'kind'], 'finish', LIME, '#ffffff'],
          'circle-stroke-color': INK,
          'circle-stroke-width': 2.5,
        },
      });
      return m;
    };

    const draw = async (job: Job): Promise<string> => {
      const el = box.current!;
      el.style.width = `${job.width}px`;
      el.style.height = `${job.height}px`;
      const m = map ?? (await setUp());
      await ready;
      m.resize();
      (m.getSource('run') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: [
          feature({ type: 'LineString', coordinates: job.points }),
          feature({ type: 'Point', coordinates: job.points[0]! }, 'start'),
          feature({ type: 'Point', coordinates: job.points.at(-1)! }, 'finish'),
        ],
      } as Data);
      let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
      for (const [lon, lat] of job.points) {
        w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
      }
      m.fitBounds([[w, s], [e, n]], { padding: { top: 22, bottom: 22, left: 26, right: 26 }, animate: false, maxZoom: 16 });
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Bản đồ tải quá lâu.')), JOB_TIMEOUT_MS);
        m.once('idle', () => {
          clearTimeout(t);
          resolve();
        });
        m.triggerRepaint();
      });
      return m.getCanvas().toDataURL('image/png').replace(/^data:[^,]*,/, '');
    };

    const pump = async () => {
      if (running) return;
      running = true;
      while (!stopped && queue.length) {
        const job = queue.shift()!;
        try {
          tell({ type: 'thumb', id: job.id, base64: await draw(job) });
        } catch (err) {
          tell({ type: 'thumb-error', id: job.id, message: err instanceof Error ? err.message : 'map error' });
        }
      }
      running = false;
    };

    const onMessage = (e: MessageEvent) => {
      try {
        const data = (typeof e.data === 'string' ? JSON.parse(e.data) : e.data) as { thumb?: unknown };
        const job = jobOf(data?.thumb);
        if (job) {
          queue.push(job);
          void pump();
        }
      } catch {
        /* not ours */
      }
    };
    window.addEventListener('message', onMessage);
    document.addEventListener('message', onMessage as EventListener); // Android WebView
    tell({ type: 'ready' });
    return () => {
      stopped = true;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('message', onMessage as EventListener);
      map?.remove();
    };
  }, []);

  return <div ref={box} style={{ width: 340, height: 150 }} aria-hidden />;
}
