import type { GpxImportConfig } from './types';

/** Defaults follow SRS v1.2 (FR-040); all are overridable per call. */
export const DEFAULT_GPX_IMPORT_CONFIG: GpxImportConfig = {
  maxFileBytes: 20 * 1024 * 1024,
  maxStepMeters: 1000,
  maxIssuesPerCode: 10,
};
