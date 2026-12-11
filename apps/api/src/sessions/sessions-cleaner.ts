import type { AccountDataCleaner } from '../accounts/types.js';
import type { SessionsService } from './sessions.service.js';

/** Deleting an account erases the Runner's sessions: routes, positions and checkpoints (CLAUDE.md rule 8). */
export class SessionsCleaner implements AccountDataCleaner {
  readonly name = 'sessions';
  constructor(private readonly sessions: SessionsService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.sessions.deleteAllOf(accountId);
  }
}
