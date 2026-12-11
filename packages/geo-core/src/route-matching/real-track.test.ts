import { readFileSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import { parseGpx } from '../gpx-import';
import { analyzeRoute } from '../route-metrics/analyze-route';
import { replayTrack, type GpsFix } from './match-fix';

/**
 * AC-010 on a REAL recorded track (not synthetic). Skipped unless both env vars are set:
 *
 *   ROUTE_GPX=/path/route.gpx TRACK_GPX=/path/recorded-run.gpx \
 *     pnpm --filter @runcheer/geo-core exec vitest run src/route-matching/real-track.test.ts
 *
 * TRACK_GPX is a GPS recording with <time> on each <trkpt> (Strava/Garmin/Apple export, or the phone app).
 * Prints a report; hard-fails only on rules that must always hold (progress never goes back).
 * Review the printed numbers by hand: there is no ground truth for a real run.
 */
const routePath = process.env.ROUTE_GPX;
const trackPath = process.env.TRACK_GPX;

function readTrack(path: string): GpsFix[] {
  const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(readFileSync(path, 'utf8'));
  const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const fixes: GpsFix[] = [];
  for (const trk of asArray(xml.gpx?.trk))
    for (const seg of asArray((trk as any).trkseg))
      for (const p of asArray((seg as any).trkpt)) {
        const time = Date.parse(String(p.time ?? ''));
        const lat = Number(p['@_lat']);
        const lon = Number(p['@_lon']);
        if (Number.isFinite(time) && Number.isFinite(lat) && Number.isFinite(lon)) fixes.push({ lat, lon, time });
      }
  return fixes.sort((a, b) => a.time - b.time);
}

describe.skipIf(!routePath || !trackPath)('AC-010 real track replay', () => {
  it('replays the recorded run against the route and prints a report', () => {
    const parsed = parseGpx(readFileSync(routePath!));
    if (!parsed.ok) throw new Error('route GPX rejected: ' + parsed.errors.map((e) => e.message).join(' | '));
    const route = analyzeRoute(parsed.route);
    const fixes = readTrack(trackPath!);
    expect(fixes.length, 'track has no timestamped points').toBeGreaterThan(10);

    const { results } = replayTrack(route.points, fixes);

    const count: Record<string, number> = {};
    for (const r of results) count[r.status] = (count[r.status] ?? 0) + 1;
    const lowConf = results.filter((r) => r.confidence?.level === 'LOW').length;

    let backwards = 0;
    let maxStep = 0;
    let maxStepAt = 0;
    let maxImpliedSpeed = 0; // m/s of progress between consecutive fixes
    const gaps: Array<{ atMin: number; seconds: number }> = [];
    for (let i = 1; i < results.length; i++) {
      const dp = results[i]!.progressMeters - results[i - 1]!.progressMeters;
      const dt = (fixes[i]!.time - fixes[i - 1]!.time) / 1000;
      if (dp < 0) backwards++;
      if (dp > maxStep) (maxStep = dp), (maxStepAt = i);
      if (dt > 0) maxImpliedSpeed = Math.max(maxImpliedSpeed, dp / dt);
      if (dt > 30) gaps.push({ atMin: Math.round((fixes[i - 1]!.time - fixes[0]!.time) / 60000), seconds: Math.round(dt) });
    }
    const offRouteRuns = results.filter((r) => r.status === 'OFF_ROUTE').length;
    const last = results[results.length - 1]!;
    const durationMin = (fixes[fixes.length - 1]!.time - fixes[0]!.time) / 60000;

    const report = {
      routeKm: +(route.totalDistanceMeters / 1000).toFixed(2),
      fixes: fixes.length,
      durationMin: +durationMin.toFixed(1),
      statusCount: count,
      lowConfidenceFixes: lowConf,
      finalProgressKm: +(last.progressMeters / 1000).toFixed(2),
      finalProgressPercent: +((last.progressMeters / route.totalDistanceMeters) * 100).toFixed(1),
      progressWentBackwards: backwards,
      biggestStepMeters: Math.round(maxStep),
      biggestStepAtFixIndex: maxStepAt,
      maxImpliedSpeedMetersPerSecond: +maxImpliedSpeed.toFixed(1),
      offRouteFixes: offRouteRuns,
      gapsOver30s: gaps.slice(0, 20),
    };
    console.log('AC-010 real-track report\n' + JSON.stringify(report, null, 2));

    // Must always hold (CLAUDE.md rule 3): progress never goes back.
    expect(backwards).toBe(0);
    expect(results.every((r) => r.dataSource === 'ESTIMATED')).toBe(true);
  });
});
