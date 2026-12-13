import type { MessageRecord, MessageRepository } from './types.js';

const copy = (m: MessageRecord): MessageRecord => structuredClone(m);
const byTime = (a: MessageRecord, b: MessageRecord) => a.createdAt - b.createdAt;

/** For tests and local runs. */
export class InMemoryMessageRepository implements MessageRepository {
  private readonly byId = new Map<string, MessageRecord>();
  async insert(m: MessageRecord) { this.byId.set(m.id, copy(m)); }
  async update(m: MessageRecord) { if (this.byId.has(m.id)) this.byId.set(m.id, copy(m)); }
  async findById(id: string) { const m = this.byId.get(id); return m && copy(m); }
  async listByRace(raceId: string) { return [...this.byId.values()].filter((m) => m.raceId === raceId).sort(byTime).map(copy); }
  async listBySession(sessionId: string, after?: number) {
    return [...this.byId.values()].filter((m) => m.sessionId === sessionId && (after === undefined || m.createdAt > after)).sort(byTime).map(copy);
  }
  async delete(id: string) { this.byId.delete(id); }
  async deleteByRace(raceId: string) { for (const [id, m] of this.byId) if (m.raceId === raceId) this.byId.delete(id); }
  async deleteBySession(sessionId: string) { for (const [id, m] of this.byId) if (m.sessionId === sessionId) this.byId.delete(id); }
  async deleteByRunner(runnerId: string) { for (const [id, m] of this.byId) if (m.runnerId === runnerId) this.byId.delete(id); }
}
