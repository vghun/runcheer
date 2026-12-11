import { haversineMeters } from '../shared/haversine';
import { DEFAULT_GPX_IMPORT_CONFIG } from './config';
import { messages } from './messages';
import { asNode, asNodes, readGpxRoot, text, toNumber, type XmlNode } from './read-gpx';
import type {
  ElevationCoverage,
  GpxImportConfig,
  GpxImportResult,
  GpxIssue,
  GpxIssueCode,
  ImportedPoint,
  ImportedRoute,
} from './types';

/** Collects issues with a per-code cap and a trailing "N more" note. */
class IssueCollector {
  private readonly items: GpxIssue[] = [];
  private readonly counts = new Map<GpxIssueCode, number>();

  constructor(private readonly maxPerCode: number) {}

  add(issue: GpxIssue): void {
    const n = (this.counts.get(issue.code) ?? 0) + 1;
    this.counts.set(issue.code, n);
    if (n <= this.maxPerCode) this.items.push(issue);
  }

  get count(): number {
    return this.items.length;
  }

  hasAny(): boolean {
    return this.counts.size > 0;
  }

  toArray(): GpxIssue[] {
    const out = [...this.items];
    for (const [code, n] of this.counts) {
      if (n > this.maxPerCode) {
        out.push({ code: 'MORE_ISSUES', message: messages.more(n - this.maxPerCode), details: { of: code, omitted: n - this.maxPerCode } });
      }
    }
    return out;
  }
}

function failure(...errors: GpxIssue[]): GpxImportResult {
  return { ok: false, errors };
}

/** FR-040: read and validate a GPX file. Pure: no I/O, no network. */
export function parseGpx(input: string | Uint8Array, config: Partial<GpxImportConfig> = {}): GpxImportResult {
  const cfg: GpxImportConfig = { ...DEFAULT_GPX_IMPORT_CONFIG, ...config };

  const read = readGpxRoot(input, cfg);
  if (!read.ok) return { ok: false, errors: read.errors };
  const gpx = read.gpx;

  // Pick the point source: tracks first, routes only when there is no track point.
  const trkSegments = asNodes(gpx['trk']).flatMap((trk) => asNodes(trk['trkseg']).map((seg) => asNodes(seg['trkpt'])));
  const rteSegments = asNodes(gpx['rte']).map((rte) => asNodes(rte['rtept']));
  const nonEmptyTrk = trkSegments.filter((s) => s.length > 0);
  const nonEmptyRte = rteSegments.filter((s) => s.length > 0);

  const warnings = new IssueCollector(cfg.maxIssuesPerCode);
  let kind: 'TRACK' | 'ROUTE';
  let segments: XmlNode[][];
  if (nonEmptyTrk.length > 0) {
    kind = 'TRACK';
    segments = nonEmptyTrk;
    if (nonEmptyRte.length > 0) warnings.add({ code: 'ROUTE_IGNORED_BECAUSE_TRACK_PRESENT', message: messages.routeIgnored() });
  } else if (nonEmptyRte.length > 0) {
    kind = 'ROUTE';
    segments = nonEmptyRte;
  } else {
    return failure({ code: 'NO_POINTS', message: messages.noPoints() });
  }

  const errors = new IssueCollector(cfg.maxIssuesPerCode);
  const points: ImportedPoint[] = [];
  const segmentStart: number[] = []; // index (0-based) of the first point of each segment
  let index = 0;

  for (const segment of segments) {
    segmentStart.push(points.length);
    for (const node of segment) {
      index += 1;
      const lat = toNumber(text(node['@_lat']));
      const lon = toNumber(text(node['@_lon']));
      let valid = true;

      if (lat === undefined || lat < -90 || lat > 90) {
        valid = false;
        const raw = text(node['@_lat']);
        const reason = lat === undefined ? (raw === undefined ? 'thiếu giá trị.' : `"${raw}" không phải số.`) : `${lat} nằm ngoài khoảng -90 đến 90.`;
        errors.add({ code: 'INVALID_COORDINATE', message: messages.invalidCoordinate(index, 'vĩ độ', reason), pointIndex: index });
      }
      if (lon === undefined || lon < -180 || lon > 180) {
        valid = false;
        const raw = text(node['@_lon']);
        const reason = lon === undefined ? (raw === undefined ? 'thiếu giá trị.' : `"${raw}" không phải số.`) : `${lon} nằm ngoài khoảng -180 đến 180.`;
        errors.add({ code: 'INVALID_COORDINATE', message: messages.invalidCoordinate(index, 'kinh độ', reason), pointIndex: index });
      }

      // An empty or absent <ele> means "no elevation"; a non-numeric one is a corrupt file.
      const rawEle = text(node['ele']);
      let ele: number | undefined;
      if (rawEle !== undefined && rawEle !== '') {
        ele = toNumber(rawEle);
        if (ele === undefined) {
          valid = false;
          errors.add({ code: 'INVALID_ELEVATION', message: messages.invalidElevation(index, rawEle), pointIndex: index });
        }
      }

      const rawTime = text(node['time']);
      let time: number | undefined;
      if (rawTime !== undefined && rawTime !== '') {
        const t = Date.parse(rawTime);
        if (Number.isNaN(t)) warnings.add({ code: 'INVALID_TIME', message: messages.invalidTime(index, rawTime), pointIndex: index });
        else time = t;
      }

      if (valid && lat !== undefined && lon !== undefined) {
        const point: ImportedPoint = { lat, lon };
        if (ele !== undefined) point.ele = ele;
        if (time !== undefined) point.time = time;
        points.push(point);
      }
    }
  }

  if (errors.hasAny()) return { ok: false, errors: errors.toArray() };

  if (points.length < 2) {
    return failure({ code: 'TOO_FEW_POINTS', message: messages.tooFewPoints(points.length), details: { points: points.length } });
  }

  // Consistency checks over the joined point list (1-based index in messages).
  const segmentStarts = new Set(segmentStart);
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    const step = haversineMeters(prev, cur);
    if (step > cfg.maxStepMeters) {
      const across = segmentStarts.has(i);
      warnings.add({
        code: 'LARGE_STEP',
        message: messages.largeStep(i + 1, step, across),
        pointIndex: i + 1,
        details: { meters: Math.round(step), acrossSegments: across },
      });
    }
    if (prev.time !== undefined && cur.time !== undefined && cur.time < prev.time) {
      warnings.add({ code: 'TIME_NOT_MONOTONIC', message: messages.timeNotMonotonic(i + 1), pointIndex: i + 1 });
    }
  }

  const pointsWithElevation = points.reduce((n, p) => (p.ele !== undefined ? n + 1 : n), 0);
  const status: ElevationCoverage = pointsWithElevation === 0 ? 'NONE' : pointsWithElevation === points.length ? 'FULL' : 'PARTIAL';
  if (status === 'NONE') warnings.add({ code: 'NO_ELEVATION', message: messages.noElevation() });
  if (status === 'PARTIAL') {
    warnings.add({ code: 'PARTIAL_ELEVATION', message: messages.partialElevation(pointsWithElevation, points.length), details: { pointsWithElevation, total: points.length } });
  }

  const firstNamed = (kind === 'TRACK' ? asNodes(gpx['trk']) : asNodes(gpx['rte'])).map((n) => text(n['name'])).find((n) => n);
  const name = firstNamed ?? text(asNode(gpx['metadata'])?.['name']);

  const route: ImportedRoute = {
    kind,
    points,
    elevation: { status, pointsWithElevation },
    segmentCount: segments.length,
    dataSource: 'ROUTE',
  };
  if (name) route.name = name;

  return { ok: true, route, warnings: warnings.toArray() };
}
