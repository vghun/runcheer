import { importCheckpoints, withStartAndFinish, type Checkpoint } from '../checkpoints';
import type { ElevationProvider, ElevationSource } from '../elevation';
import { resolveElevation } from '../elevation';
import { parseGpx, type GpxIssue } from '../gpx-import';
import { analyzeRoute, computeRouteStats, type AnalyzedRoute, type RouteStats } from '../route-metrics';

/** The body of `POST /sessions`, minus the optional race name. The server stores it as sent. */
export interface SessionStartPayload {
  route: {
    name?: string;
    points: Array<{ lat: number; lon: number; ele?: number }>;
    elevationSource: ElevationSource;
    elevationProvider?: string;
  };
  checkpoints: Checkpoint[];
}

export type PreparedRoute =
  | { status: 'REJECTED'; errors: GpxIssue[] }
  | {
      status: 'READY';
      route: AnalyzedRoute;
      stats: RouteStats;
      source: ElevationSource;
      provider?: string;
      /** The file's own checkpoints plus START and FINISH. Nothing else is invented. */
      checkpoints: Checkpoint[];
      /** Vietnamese lines to show the Runner: what was imported, skipped, or needs a choice. */
      notes: string[];
      /** Warnings about the file itself (FR-040). */
      warnings: GpxIssue[];
      payload: SessionStartPayload;
    };

export interface PrepareOptions {
  /** Ids for checkpoints. Passed in so this stays pure (the app uses a UUID, tests a counter). */
  makeId: () => string;
  /** DEM source for a GPX without elevation. Without one, missing elevation stays missing (never invented). */
  elevationProvider?: ElevationProvider;
}

/**
 * From the bytes of a GPX file to everything a session needs, the same way on the web and on the phone:
 * parse and check (FR-040), distance (FR-041), elevation and stats (FR-042), checkpoints from the file's
 * waypoints (FR-049) plus START and FINISH (FR-048), and the payload for the server.
 */
export async function prepareSessionRoute(bytes: Uint8Array, options: PrepareOptions): Promise<PreparedRoute> {
  const parsed = parseGpx(bytes);
  if (!parsed.ok) return { status: 'REJECTED', errors: parsed.errors };

  const analyzed = analyzeRoute(parsed.route);
  const resolution = await resolveElevation(analyzed, options.elevationProvider);
  const route = resolution.route;
  const stats = computeRouteStats(resolution);

  const notes: string[] = [];
  let checkpoints: Checkpoint[] = [];
  const imported = importCheckpoints({ format: 'GPX', content: bytes }, route, stats, { makeId: options.makeId });
  if (imported.status === 'FAILED') notes.push(...imported.errors.map((e) => e.message));
  else if (imported.status === 'NONE_FOUND') notes.push('File không có checkpoint. Chỉ có điểm xuất phát và đích do hệ thống thêm.');
  else {
    checkpoints = imported.created;
    if (imported.created.length > 0) notes.push(`Đã nhập ${imported.created.length} checkpoint từ file.`);
    notes.push(...imported.rejected.map((r) => r.message), ...imported.warnings.map((w) => w.message));
    if (imported.needsChoice.length > 0) {
      notes.push(`${imported.needsChoice.length} checkpoint gần nhiều đoạn của tuyến nên chưa gắn được vị trí; hãy chọn km ở trang "Xem tuyến" trên web.`);
    }
  }
  checkpoints = withStartAndFinish(checkpoints, route, stats, options.makeId);

  const payload: SessionStartPayload = {
    route: {
      ...(route.name ? { name: route.name } : {}),
      points: route.points.map((p) => ({ lat: p.lat, lon: p.lon, ...(p.ele !== undefined ? { ele: p.ele } : {}) })),
      elevationSource: resolution.source,
      ...(resolution.provider ? { elevationProvider: resolution.provider } : {}),
    },
    checkpoints,
  };

  return {
    status: 'READY',
    route,
    stats,
    source: resolution.source,
    ...(resolution.provider ? { provider: resolution.provider } : {}),
    checkpoints,
    notes,
    warnings: parsed.warnings,
    payload,
  };
}
