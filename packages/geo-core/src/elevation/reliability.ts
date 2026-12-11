import type { AnalyzedPoint } from '../route-metrics/analyze-route';
import type { ElevationConfig } from './config';

export type ElevationReasonCode = 'MANY_ZERO_VALUES' | 'LARGE_ELEVATION_JUMP';

export interface ElevationReason {
  code: ElevationReasonCode;
  /** Vietnamese, user-facing. */
  message: string;
}

/** FR-042: flag elevation that cannot be trusted, with the reason. Expects every point to have `ele`. */
export function findElevationProblems(points: readonly AnalyzedPoint[], cfg: ElevationConfig): ElevationReason[] {
  const reasons: ElevationReason[] = [];
  if (points.length === 0) return reasons;

  const zeros = points.reduce((n, p) => (p.ele === 0 ? n + 1 : n), 0);
  if (zeros / points.length > cfg.zeroElevationFractionThreshold) {
    reasons.push({
      code: 'MANY_ZERO_VALUES',
      message: `${zeros}/${points.length} điểm có độ cao đúng bằng 0 m, nhiều khả năng là thiếu dữ liệu.`,
    });
  }

  let jumps = 0;
  let firstJumpIndex = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dEle = Math.abs((b.ele ?? 0) - (a.ele ?? 0));
    if (dEle < cfg.maxElevationJumpMeters) continue;
    const dDist = b.distanceMeters - a.distanceMeters;
    if (dDist <= 0 || dEle / dDist > cfg.maxGradeBetweenPoints) {
      jumps += 1;
      if (jumps === 1) firstJumpIndex = i + 1;
    }
  }
  if (jumps > 0) {
    reasons.push({
      code: 'LARGE_ELEVATION_JUMP',
      message: `Có ${jumps} bước nhảy độ cao bất thường giữa hai điểm liên tiếp (đầu tiên ở điểm thứ ${firstJumpIndex}).`,
    });
  }
  return reasons;
}
