import type { RaceRecord, RaceRepository } from './types.js';

const copy = (r: RaceRecord): RaceRecord => structuredClone(r);

/** For tests and local runs. */
export class InMemoryRaceRepository implements RaceRepository {
  private readonly byId = new Map<string, RaceRecord>();
  async insert(r: RaceRecord) { this.byId.set(r.id, copy(r)); }
  async update(r: RaceRecord) { if (this.byId.has(r.id)) this.byId.set(r.id, copy(r)); }
  async findById(id: string) { const r = this.byId.get(id); return r && copy(r); }
  async listByRunner(runnerId: string) {
    return [...this.byId.values()].filter((r) => r.runnerId === runnerId).sort((a, b) => a.scheduledStartAt - b.scheduledStartAt).map(copy);
  }
  async delete(id: string) { this.byId.delete(id); }
  async deleteByRunner(runnerId: string) {
    for (const [id, r] of this.byId) if (r.runnerId === runnerId) this.byId.delete(id);
  }
}
