import type { ProgressSample } from './pace';

/**
 * Parts of the route the Runner did not run (owner request 16/12/2026, long run 13/12: turned back about 600 m
 * before the turn-around of an out-and-back, so progress jumped from km 6.1 to km 7.5 with GPS working all along).
 *
 * Progress along the route never goes back, so a Runner who leaves the route or turns back early shows up as
 * progress that holds, then jumps forward faster than they can run. That is not lost GPS (with no GPS the Runner
 * keeps their own speed through the gap). Values proposed, not approved by the owner.
 */
export interface SkipConfig {
  /** A jump shorter than this is GPS noise or a corner cut, not a skipped part. */
  minSkipMeters: number;
  /** The jump is a skip when it is this many times faster than the Runner's own recent speed. */
  speedFactor: number;
  /** Never faster than this, whatever the recent speed (2:00 /km), also the limit when there is no recent speed. */
  maxRunMetersPerSecond: number;
  /** The recent speed is read over this long before the progress stopped moving… */
  referenceSeconds: number;
  /** …and only when there is at least this much of it. */
  minReferenceSeconds: number;
}

export const DEFAULT_SKIP_CONFIG: SkipConfig = {
  minSkipMeters: 250,
  speedFactor: 1.6,
  maxRunMetersPerSecond: 1000 / 120,
  referenceSeconds: 600,
  minReferenceSeconds: 120,
};

export interface SkippedSection {
  /** Along the route: where progress stood, and where it jumped to (ESTIMATED). */
  fromMeters: number;
  toMeters: number;
  /** When the jump was seen. */
  atMs: number;
  /**
   * The part of it not run: the jump less what the Runner could have run in that time at their recent speed.
   * Distance and pace of the run leave it out; the award counts without it.
   */
  notRunMeters: number;
}

/** Progress in order, never back, time always on (the server refuses anything else; stay safe anyway). */
function cleaned(samples: readonly ProgressSample[], startedAtMs: number): ProgressSample[] {
  const pts: ProgressSample[] = [{ time: startedAtMs, progressMeters: 0 }];
  for (const s of samples) {
    const prev = pts[pts.length - 1]!;
    if (s.time <= prev.time || s.progressMeters < prev.progressMeters) continue;
    pts.push(s);
  }
  return pts;
}

export function skippedSections(samples: readonly ProgressSample[], startedAtMs: number, config: Partial<SkipConfig> = {}): SkippedSection[] {
  const cfg: SkipConfig = { ...DEFAULT_SKIP_CONFIG, ...config };
  const pts = cleaned(samples, startedAtMs);
  const out: SkippedSection[] = [];
  /** The first sample at the current progress: when progress last moved. */
  let held = pts[0]!;
  let open: SkippedSection | undefined;
  let openLimit = 0;

  const recentSpeed = (at: ProgressSample): number | undefined => {
    const since = at.time - cfg.referenceSeconds * 1000;
    let from = pts[0]!;
    for (const p of pts) {
      if (p.time > at.time) break;
      if (p.time <= since) from = p;
    }
    const seconds = (at.time - from.time) / 1000;
    // A skip just before is not the Runner's speed.
    const notRun = out.filter((x) => x.atMs > from.time && x.atMs <= at.time).reduce((sum, x) => sum + x.notRunMeters, 0);
    return seconds >= cfg.minReferenceSeconds ? Math.max(0, at.progressMeters - from.progressMeters - notRun) / seconds : undefined;
  };

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const dp = b.progressMeters - a.progressMeters;
    if (dp <= 0) continue;
    const seconds = Math.max((b.time - held.time) / 1000, 0.001);
    const speed = dp / seconds;
    if (open && speed > openLimit) {
      // Still snapping forward right after a skip: the same skip.
      open.toMeters = b.progressMeters;
      open.notRunMeters += dp;
    } else {
      open = undefined;
      const ref = recentSpeed(held);
      const limit = Math.min(ref !== undefined ? ref * cfg.speedFactor : cfg.maxRunMetersPerSecond, cfg.maxRunMetersPerSecond);
      if (dp >= cfg.minSkipMeters && speed > limit) {
        const ran = (ref ?? 0) * seconds;
        open = { fromMeters: a.progressMeters, toMeters: b.progressMeters, atMs: b.time, notRunMeters: Math.max(0, dp - ran) };
        openLimit = limit;
        out.push(open);
      }
    }
    held = b;
  }
  return out.map((s) => ({ ...s, notRunMeters: Math.min(s.notRunMeters, s.toMeters - s.fromMeters) }));
}

export const skippedMeters = (sections: readonly SkippedSection[]) => sections.reduce((sum, s) => sum + s.notRunMeters, 0);

/** "Bỏ qua km 6,1–7,7" for the result screen and the award. */
export function skippedText(sections: readonly SkippedSection[]): string | undefined {
  if (!sections.length) return undefined;
  const km = (m: number) => (m / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  const one = (s: SkippedSection) => `km ${km(s.fromMeters)}–${km(s.toMeters)}`;
  return `Bỏ qua ${sections.slice(0, 3).map(one).join(', ')}${sections.length > 3 ? '…' : ''}`;
}

/** The note under the map and the stats: what was skipped and that it is left out (ESTIMATED). */
export function skippedNotice(sections: readonly SkippedSection[]): string | undefined {
  const where = skippedText(sections);
  if (!where) return undefined;
  const total = (skippedMeters(sections) / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  return `${where}: khoảng ${total} km tuyến không chạy qua (quay đầu sớm hoặc đi đường khác, GPS vẫn có). Cự ly và pace không tính phần này.`;
}
