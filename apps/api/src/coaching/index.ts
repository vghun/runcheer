import type { AccountDataCleaner } from '../accounts/types.js';
import type { CoachingService } from './coaching.service.js';

export { CoachingService, DEFAULT_COACHING_CONFIG, vietnamToday, normalizeCode } from './coaching.service.js';
export type { CoachingError, CoachingResult, AssignedView, CoachAssignmentView, CoachFeedbackView, CoachGroupView } from './coaching.service.js';
export { InMemoryCoachingRepository } from './in-memory.js';
export type * from './types.js';

/** Deleting an account erases the groups it coached, its memberships and its statuses. */
export class CoachingCleaner implements AccountDataCleaner {
  readonly name = 'coaching';
  constructor(private readonly coaching: CoachingService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.coaching.deleteAllOf(accountId);
  }
}
