import type { AccountDataCleaner } from '../accounts/types.js';
import type { TrainingService } from './training.service.js';
import type { PlanDaysService } from './plan-days.js';

export { TrainingService, DEFAULT_TRAINING_CONFIG } from './training.service.js';
export type { TrainingError, TrainingResult } from './training.service.js';
export { InMemoryTrainingRepository } from './in-memory.js';
export { PlanDaysService, InMemoryPlanDaysRepository, DEFAULT_PLAN_DAYS_CONFIG } from './plan-days.js';
export type { PersonalPlanDay, PlanDayRecord, PlanDaysRepository, PlanDaysConfig } from './plan-days.js';
export type * from './types.js';

/** Deleting an account erases the Runner's training plan, the pasted personal plan too. */
export class TrainingCleaner implements AccountDataCleaner {
  readonly name = 'training';
  constructor(
    private readonly training: TrainingService,
    private readonly planDays?: PlanDaysService,
  ) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.training.deleteAllOf(accountId);
    await this.planDays?.deleteAllOf(accountId);
  }
}
