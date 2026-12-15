import type { SampleData, SessionRecord, SessionRepository } from './types.js';

const copy = (r: SessionRecord): SessionRecord => structuredClone(r);

/** For tests and local runs. The Supabase repository will implement the same interface. */
export class InMemorySessionRepository implements SessionRepository {
  private readonly byId = new Map<string, SessionRecord>();
  async insert(r: SessionRecord) { this.byId.set(r.id, copy(r)); }
  async update(r: SessionRecord) {
    const stored = this.byId.get(r.id);
    this.byId.set(r.id, { ...copy(r), samples: stored?.samples ?? [] });
  }
  async replaceRun(r: SessionRecord) { if (this.byId.has(r.id)) this.byId.set(r.id, copy(r)); }
  async appendSamples(id: string, samples: SampleData[]) { this.byId.get(id)?.samples.push(...structuredClone(samples)); }
  async findById(id: string) { const r = this.byId.get(id); return r && copy(r); }
  async listByRunner(runnerId: string) {
    return [...this.byId.values()].filter((r) => r.runnerId === runnerId).sort((a, b) => a.startedAt - b.startedAt).map(copy);
  }
  async delete(id: string) { this.byId.delete(id); }
  async deleteByRunner(runnerId: string) {
    for (const [id, r] of this.byId) if (r.runnerId === runnerId) this.byId.delete(id);
  }
}
