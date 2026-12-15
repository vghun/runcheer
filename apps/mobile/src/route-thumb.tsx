import { shareRouteLayout, type LatLon } from '@runcheer/geo-core';
import { useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';
import type { RunResultData, RunView } from './run-view';
import { colors } from './theme';

/** Points drawn in a thumbnail at most (the line is a few dozen pixels wide). */
const THUMB_POINTS = 240;

/**
 * The line a run left, as on the share image: the watch's track for a file run, the part of the route already run for
 * an app run (`runMap.done`, never raw GPS). Empty when there is nothing to draw.
 */
export function runLineOf(result: RunResultData, view: RunView): { points: readonly LatLon[]; distances?: readonly number[] } {
  const fileRoute = view.file && result.route && result.route.points.length >= 2 ? result.route.points : undefined;
  if (fileRoute) {
    const d = result.import?.routeDistances;
    return d && d.length === fileRoute.length ? { points: fileRoute, distances: d } : { points: fileRoute };
  }
  return { points: view.map?.done ?? [] };
}

const pathOf = (pts: ReadonlyArray<readonly [number, number]>) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');

/**
 * Two lines side by side, like the share image: the Runner's (thick) and the companion's (thin, lime) beside it.
 * Laid out by geo-core `shareRouteLayout`, whole (no ends cut: only the Runner and friends see it, who see the map anyway).
 */
export function RouteLines({
  points,
  distances,
  width,
  height,
  pad = 9,
  stroke = 3.2,
  color = '#ffffff',
  sideColor = colors.ac,
  gap = 3.6,
}: {
  points: readonly LatLon[];
  distances?: readonly number[] | undefined;
  width: number;
  height: number;
  pad?: number;
  stroke?: number;
  color?: string;
  sideColor?: string;
  gap?: number;
}) {
  const layout = useMemo(
    () =>
      shareRouteLayout(points, { trim: false, ...(distances ? { distances } : {}) }, {
        width,
        height,
        routeBox: { x: pad, y: pad, w: width - 2 * pad, h: height - 2 * pad },
        sideOffsetPx: gap,
        tickPx: 0,
        maxPoints: THUMB_POINTS,
      }),
    [points, distances, width, height, pad, gap],
  );
  if (layout.path.length < 2) return null;
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <Path d={pathOf(layout.path)} stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {layout.side.map((piece, i) =>
        piece.length >= 2 ? <Path key={i} d={pathOf(piece)} stroke={sideColor} strokeWidth={Math.max(1.2, stroke * 0.55)} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null,
      )}
    </Svg>
  );
}
