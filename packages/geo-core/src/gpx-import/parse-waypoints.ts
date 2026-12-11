import { DEFAULT_GPX_IMPORT_CONFIG } from './config';
import { asNodes, readGpxRoot, text, toNumber } from './read-gpx';
import type { GpxImportConfig, GpxIssue } from './types';

/** A waypoint (<wpt>) of a GPX file, e.g. an organizer's checkpoint. Only what the file says; nothing is filled in. */
export interface GpxWaypoint {
  /** 1-based position among the <wpt> elements of the file. */
  index: number;
  name?: string;
  lat: number;
  lon: number;
  /** <desc> */
  description?: string;
  /** <cmt> */
  comment?: string;
  /** <type>, free text in GPX. */
  type?: string;
}

export interface WaypointIssue {
  index: number;
  message: string;
}

export type ParseWaypointsResult =
  | { ok: true; waypoints: GpxWaypoint[]; rejected: WaypointIssue[] }
  | { ok: false; errors: GpxIssue[] };

/**
 * FR-049: read the <wpt> elements of a GPX file. A file without any is fine (not every GPX has checkpoints):
 * the result is an empty list. A waypoint with a bad coordinate is reported and left out.
 */
export function parseGpxWaypoints(input: string | Uint8Array, config: Partial<GpxImportConfig> = {}): ParseWaypointsResult {
  const cfg: GpxImportConfig = { ...DEFAULT_GPX_IMPORT_CONFIG, ...config };
  const read = readGpxRoot(input, cfg);
  if (!read.ok) return { ok: false, errors: read.errors };

  const waypoints: GpxWaypoint[] = [];
  const rejected: WaypointIssue[] = [];
  asNodes(read.gpx['wpt']).forEach((node, i) => {
    const index = i + 1;
    const lat = toNumber(text(node['@_lat']));
    const lon = toNumber(text(node['@_lon']));
    if (lat === undefined || lat < -90 || lat > 90) {
      rejected.push({ index, message: `Điểm mốc thứ ${index} có vĩ độ không hợp lệ.` });
      return;
    }
    if (lon === undefined || lon < -180 || lon > 180) {
      rejected.push({ index, message: `Điểm mốc thứ ${index} có kinh độ không hợp lệ.` });
      return;
    }
    const waypoint: GpxWaypoint = { index, lat, lon };
    const name = text(node['name']);
    if (name) waypoint.name = name;
    const desc = text(node['desc']);
    if (desc) waypoint.description = desc;
    const cmt = text(node['cmt']);
    if (cmt) waypoint.comment = cmt;
    const type = text(node['type']);
    if (type) waypoint.type = type;
    waypoints.push(waypoint);
  });
  return { ok: true, waypoints, rejected };
}
