export {
  awardEligibility,
  awardReasonText,
  DEFAULT_AWARD_CONFIG,
  DEFAULT_FILE_MATCH_CONFIG,
  fileMatchesRun,
  fileMatchText,
  gapsText,
  progressGaps,
  shareNearRoute,
} from './award';
export type { AwardConfig, AwardEligibility, AwardInput, AwardReason, FileMatch, FileMatchConfig, ProgressGap, RaceKind } from './award';
export { countPoints, DEFAULT_STROKE_LIMITS, SIGNATURE_ASPECT, simplifyStrokes, strokesProblem } from './strokes';
export type { Stroke, StrokeLimits, StrokePoint } from './strokes';
