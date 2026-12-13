import type { AccountDataCleaner } from '../accounts/types.js';
import type { TrainingService } from './training.service.js';

export { TrainingService, DEFAULT_TRAINING_CONFIG } from './training.service.js';
export type { TrainingError, TrainingResult } from './training.service.js';
export { InMemoryTrainingRepository } from './in-memory.js';
export type * from './types.js';

/** Deleting an account erases the Runner's training plan. */
export class TrainingCleaner implements AccountDataCleaner {
  readonly name = 'training';
  constructor(private readonly training: TrainingService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.training.deleteAllOf(accountId);
  }
}
