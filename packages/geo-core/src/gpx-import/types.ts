import type { DataSource } from '@runcheer/shared-types';

export interface GpxImportConfig {
  /** Maximum accepted file size in bytes (FR-040 default: 20 MB). */
  maxFileBytes: number;
  /** A step between two consecutive points longer than this raises a LARGE_STEP warning. */
  maxStepMeters: number;
  /** Cap on reported issues per issue code, to keep messages readable. */
  maxIssuesPerCode: number;
}

export type GpxErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_XML'
  | 'NOT_GPX'
  | 'NO_POINTS'
  | 'TOO_FEW_POINTS'
  | 'INVALID_COORDINATE'
  | 'INVALID_ELEVATION';

export type GpxWarningCode =
  | 'LARGE_STEP'
  | 'TIME_NOT_MONOTONIC'
  | 'INVALID_TIME'
  | 'PARTIAL_ELEVATION'
  | 'NO_ELEVATION'
  | 'ROUTE_IGNORED_BECAUSE_TRACK_PRESENT';

export type GpxIssueCode = GpxErrorCode | GpxWarningCode | 'MORE_ISSUES';

export interface GpxIssue {
  code: GpxIssueCode;
  /** Vietnamese, user-facing. */
  message: string;
  /** 1-based index over all points, in file order after segments are joined. */
  pointIndex?: number;
  details?: Record<string, string | number | boolean>;
}

export interface ImportedPoint {
  lat: number;
  lon: number;
  /** Meters, taken from the file. Left undefined when the file has none; never filled in. */
  ele?: number;
  /** Epoch milliseconds, only when the file has a valid time. */
  time?: number;
}

export type ElevationCoverage = 'FULL' | 'PARTIAL' | 'NONE';

export interface ImportedRoute {
  name?: string;
  kind: 'TRACK' | 'ROUTE';
  points: ImportedPoint[];
  elevation: { status: ElevationCoverage; pointsWithElevation: number };
  segmentCount: number;
  dataSource: Extract<DataSource, 'ROUTE'>;
}

export type GpxImportResult =
  | { ok: true; route: ImportedRoute; warnings: GpxIssue[] }
  | { ok: false; errors: GpxIssue[] };
