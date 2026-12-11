import type { ShareLinksService } from '../share-links/index.js';
import type { AccountDataCleaner } from './types.js';

/** Deleting an account revokes every share link of the Runner, so old links open nothing. */
export class ShareLinksCleaner implements AccountDataCleaner {
  readonly name = 'share-links';
  constructor(private readonly links: ShareLinksService) {}
  async deleteAllDataOf(accountId: string, now: number): Promise<void> {
    for (const link of await this.links.listLinks(accountId)) {
      if (link.status === 'ACTIVE') await this.links.revokeLink(accountId, link.id, now);
    }
  }
}
