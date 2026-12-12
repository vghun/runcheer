import type { ShareLinkRecord, ShareLinkRepository } from './types.js';

/** For tests and local runs. The Supabase repository will implement the same interface. */
export class InMemoryShareLinkRepository implements ShareLinkRepository {
  private readonly byId = new Map<string, ShareLinkRecord>();

  async insert(record: ShareLinkRecord): Promise<void> {
    this.byId.set(record.id, { ...record });
  }

  async update(record: ShareLinkRecord): Promise<void> {
    this.byId.set(record.id, { ...record });
  }

  async findById(id: string): Promise<ShareLinkRecord | undefined> {
    const found = this.byId.get(id);
    return found && { ...found };
  }

  async findByTokenHash(tokenHash: string): Promise<ShareLinkRecord | undefined> {
    for (const record of this.byId.values()) if (record.tokenHash === tokenHash) return { ...record };
    return undefined;
  }

  async delete(id: string): Promise<void> {
    this.byId.delete(id);
  }

  async listByRunner(runnerId: string): Promise<ShareLinkRecord[]> {
    return [...this.byId.values()].filter((r) => r.runnerId === runnerId).sort((a, b) => a.createdAt - b.createdAt).map((r) => ({ ...r }));
  }
}
