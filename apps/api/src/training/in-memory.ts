import type { TrainingRepository, WorkoutRecord } from './types.js';

const copy = (r: WorkoutRecord): WorkoutRecord => structuredClone(r);

/** For tests and local runs. */
export class InMemoryTrainingRepository implements TrainingRepository {
  private readonly byId = new Map<string, WorkoutRecord>();
  async insert(r: WorkoutRecord) { this.byId.set(r.id, copy(r)); }
  async update(r: WorkoutRecord) { if (this.byId.has(r.id)) this.byId.set(r.id, copy(r)); }
  async findById(id: string) { const r = this.byId.get(id); return r && copy(r); }
  async listByRunner(runnerId: string, from: string, to: string) {
    return [...this.byId.values()]
      .filter((r) => r.runnerId === runnerId && r.date >= from && r.date <= to)
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
      .map(copy);
  }
  async countByRunner(runnerId: string) { return [...this.byId.values()].filter((r) => r.runnerId === runnerId).length; }
  async delete(id: string) { this.byId.delete(id); }
  async deleteByRunner(runnerId: string) {
    for (const [id, r] of this.byId) if (r.runnerId === runnerId) this.byId.delete(id);
  }
}
