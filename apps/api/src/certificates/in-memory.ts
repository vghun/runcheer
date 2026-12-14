import type { CertificateRecord, CertificateRepository } from './types.js';

/** For tests and local runs. */
export class InMemoryCertificateRepository implements CertificateRepository {
  private rows: CertificateRecord[] = [];
  async insert(c: CertificateRecord) { this.rows.push({ ...c }); }
  async update(c: CertificateRecord) { this.rows = this.rows.map((r) => (r.id === c.id ? { ...c } : r)); }
  async findById(id: string) { const r = this.rows.find((x) => x.id === id); return r && { ...r }; }
  async findByTokenHash(hash: string) { const r = this.rows.find((x) => x.tokenHash === hash); return r && { ...r }; }
  async listByRunner(id: string) { return this.rows.filter((r) => r.runnerId === id).sort((a, b) => b.createdAt - a.createdAt).map((r) => ({ ...r })); }
  async delete(id: string) { this.rows = this.rows.filter((r) => r.id !== id); }
  async deleteBySession(id: string) { this.rows = this.rows.filter((r) => r.sessionId !== id); }
  async deleteByRunner(id: string) { this.rows = this.rows.filter((r) => r.runnerId !== id); }
}
