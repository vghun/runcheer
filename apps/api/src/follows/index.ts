import type { AccountDataCleaner } from '../accounts/types.js';
import type { FollowsService } from './follows.service.js';

export { FollowsService, DEFAULT_FOLLOWS_CONFIG } from './follows.service.js';
export type { FollowsError, FollowsResult, PersonCard, PersonProfile, Relation } from './follows.service.js';
export { InMemoryFollowsRepository } from './in-memory.js';
export { PgFollowsRepository } from './pg-repository.js';
export type * from './types.js';

/** Deleting an account ends every follow in both directions and its profile code. */
export class FollowsCleaner implements AccountDataCleaner {
  readonly name = 'follows';
  constructor(private readonly follows: FollowsService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.follows.deleteAllOf(accountId);
  }
}
