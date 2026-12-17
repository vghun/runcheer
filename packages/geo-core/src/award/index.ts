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
export { cleanWishText, countPoints, DEFAULT_STROKE_LIMITS, DEFAULT_WISH_FONT, isWishFont, MAX_WISH_TEXT, SIGNATURE_ASPECT, simplifyStrokes, strokesProblem, WISH_FONTS, wishCardOf, wishProblem } from './strokes';
export type { Stroke, StrokeLimits, StrokePoint, WishCard, WishFont } from './strokes';
