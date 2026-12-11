import type { Checkpoint } from './create-checkpoint';

export type CheckpointStatus =
  /** The Runner confirmed it. The only case shown as "Đã qua". Label: CONFIRMED. */
  | 'CONFIRMED_PASSED'
  /** Not confirmed, but the estimated progress is at or beyond it. Label: ESTIMATED. */
  | 'ESTIMATED_PASSED'
  /** Not confirmed and still ahead of the estimated progress. */
  | 'UPCOMING'
  /** Not confirmed and there is no progress estimate yet, so nothing can be said. */
  | 'UNKNOWN';

export interface CheckpointView {
  checkpoint: Checkpoint;
  status: CheckpointStatus;
  /** Vietnamese text for the status. */
  label: string;
  /** The first upcoming checkpoint: the one the Runner reaches next. */
  isNext: boolean;
  /** Meters along the route from the estimated progress to it. Only for UPCOMING. Label: ESTIMATED. */
  distanceToMeters?: number;
}

const LABELS: Record<CheckpointStatus, string> = {
  CONFIRMED_PASSED: 'Đã qua',
  ESTIMATED_PASSED: 'Ước tính đã qua',
  UPCOMING: 'Sắp tới',
  UNKNOWN: 'Chưa rõ vị trí Runner',
};

/**
 * FR-050: where each checkpoint stands. In route order.
 * "Đã qua" is only for a checkpoint the Runner confirmed; one the estimate has passed is "Ước tính đã qua".
 * `progressMeters` is the estimated progress along the route (FR-046/047), or undefined before the first match.
 */
export function classifyCheckpoints(checkpoints: readonly Checkpoint[], progressMeters: number | undefined): CheckpointView[] {
  const sorted = [...checkpoints].sort((a, b) => a.distanceMeters - b.distanceMeters);
  let nextTaken = false;
  return sorted.map((checkpoint) => {
    let status: CheckpointStatus;
    if (checkpoint.confirmed) status = 'CONFIRMED_PASSED';
    else if (progressMeters === undefined) status = 'UNKNOWN';
    else status = checkpoint.distanceMeters <= progressMeters ? 'ESTIMATED_PASSED' : 'UPCOMING';

    const view: CheckpointView = { checkpoint, status, label: LABELS[status], isNext: false };
    if (status === 'UPCOMING' && progressMeters !== undefined) {
      view.distanceToMeters = checkpoint.distanceMeters - progressMeters;
      if (!nextTaken) {
        view.isNext = true;
        nextTaken = true;
      }
    }
    return view;
  });
}

/** The Runner confirms passing a checkpoint ("xác nhận đã qua"). Returns a new checkpoint. */
export function confirmCheckpoint(checkpoint: Checkpoint, atMs: number): Checkpoint {
  return { ...checkpoint, confirmed: true, confirmedAt: atMs };
}

/** Undo a confirmation made by mistake. Returns a new checkpoint. */
export function clearCheckpointConfirmation(checkpoint: Checkpoint): Checkpoint {
  const { confirmed: _confirmed, confirmedAt: _confirmedAt, ...rest } = checkpoint;
  void _confirmed;
  void _confirmedAt;
  return rest;
}
