import type { AccountDataCleaner } from '../accounts/types.js';
import type { SignaturesService } from './signatures.service.js';

export { SignaturesService, DEFAULT_SIGNATURES_LIMITS } from './signatures.service.js';
export type { SignatureError, SignatureResult, SpectatorSignatureView } from './signatures.service.js';
export { InMemorySignatureRepository } from './in-memory.js';
export { PgSignatureRepository } from './pg-repository.js';
export type * from './types.js';

/** Deleting an account erases the signatures on its races (CLAUDE.md rule 8). */
export class SignaturesCleaner implements AccountDataCleaner {
  readonly name = 'signatures';
  constructor(private readonly signatures: SignaturesService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.signatures.deleteAllOf(accountId);
  }
}
