import type { AccountDataCleaner } from '../accounts/types.js';
import type { MessagesService } from './messages.service.js';

export { MessagesService, DEFAULT_MESSAGES_LIMITS } from './messages.service.js';
export type { MessageError, MessageResult, SpectatorMessagesView } from './messages.service.js';
export { InMemoryMessageRepository } from './in-memory.js';
export { InMemoryVoiceStorage, SupabaseVoiceStorage, readWav, type VoiceStorage } from './voice-storage.js';
export type * from './types.js';

/** Deleting an account erases the messages written to that Runner (CLAUDE.md rule 8). */
export class MessagesCleaner implements AccountDataCleaner {
  readonly name = 'messages';
  constructor(private readonly messages: MessagesService) {}
  async deleteAllDataOf(accountId: string): Promise<void> {
    await this.messages.deleteAllOf(accountId);
  }
}
