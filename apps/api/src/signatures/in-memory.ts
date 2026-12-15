import type { SignatureRecord, SignatureRepository } from './types.js';

const copy = (r: SignatureRecord): SignatureRecord => structuredClone(r);
const order = (a: SignatureRecord, b: SignatureRecord) => a.position - b.position || a.createdAt - b.createdAt;

/** For tests and local runs. */
export class InMemorySignatureRepository implements SignatureRepository {
  private readonly byId = new Map<string, SignatureRecord>();
  async insert(r: SignatureRecord) { this.byId.set(r.id, copy(r)); }
  async update(r: SignatureRecord) { if (this.byId.has(r.id)) this.byId.set(r.id, copy(r)); }
  async findById(id: string) { const r = this.byId.get(id); return r && copy(r); }
  async listByRace(raceId: string) { return [...this.byId.values()].filter((r) => r.raceId === raceId).sort(order).map(copy); }
  async delete(id: string) { this.byId.delete(id); }
  async deleteByRace(raceId: string) { for (const [id, r] of this.byId) if (r.raceId === raceId) this.byId.delete(id); }
  async deleteByRunner(runnerId: string) { for (const [id, r] of this.byId) if (r.runnerId === runnerId) this.byId.delete(id); }
}
