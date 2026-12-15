import type { AccountDataCleaner } from '../accounts/types.js';
import type { RacesService } from './races.service.js';

export { RacesService, DEFAULT_RACES_CONFIG, parseKindInfo } from './races.service.js';
export type { RaceError, RaceResult } from './races.service.js';
export { InMemoryRaceRepository } from './in-memory.js';
export type * from './types.js';

/** Deleting an account erases the Runner's races (CLAUDE.md rule 8). */
export class RacesCleaner implements AccountDataCleaner {
  readonly name = 'races';
  constructor(private readonly races: RacesService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.races.deleteAllOf(accountId);
  }
}
