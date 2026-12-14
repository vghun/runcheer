import type { AccountDataCleaner } from '../accounts/types.js';
import type { CertificatesService } from './certificates.service.js';

export { CertificatesService, DEFAULT_CERTIFICATES_CONFIG, signaturesOf } from './certificates.service.js';
export type { CertificateView, PublicCertificate, Signatures } from './certificates.service.js';
export { InMemoryCertificateRepository } from './in-memory.js';
export { PgCertificateRepository } from './pg-repository.js';
export type * from './types.js';

/** Deleting an account deletes its certificates (their links stop working). */
export class CertificatesCleaner implements AccountDataCleaner {
  readonly name = 'certificates';
  constructor(private readonly certificates: CertificatesService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.certificates.deleteAllOf(accountId);
  }
}
