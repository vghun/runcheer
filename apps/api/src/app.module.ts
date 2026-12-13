import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { AccountsController } from './accounts/accounts.controller.js';
import { AccountsService } from './accounts/accounts.service.js';
import { OutboxMailer } from './accounts/in-memory.js';
import { ScryptPasswordHasher } from './accounts/password.js';
import { ShareLinksCleaner } from './accounts/share-links-cleaner.js';
import { readConfig } from './config.js';
import { createPersistence, type Persistence } from './persistence.js';
import { InMemoryVoiceStorage, MessagesCleaner, MessagesService, SupabaseVoiceStorage } from './messages/index.js';
import { RunnerMessagesController, SpectatorMessagesController } from './messages/messages.controller.js';
import { RacesCleaner, RacesService } from './races/index.js';
import { RacesController } from './races/races.controller.js';
import { SessionsCleaner, SessionsService } from './sessions/index.js';
import { SessionsController } from './sessions/sessions.controller.js';
import { ShareLinksService } from './share-links/index.js';
import { ShareLinksController, WEB_BASE_URL } from './share-links/share-links.controller.js';
import { SpectatorController } from './spectator/spectator.controller.js';
import { SpectatorService } from './spectator/spectator.service.js';

const PERSISTENCE = Symbol('PERSISTENCE');

/**
 * Wiring. Settings come from the environment (apps/api/.env, see .env.example), read when the app starts:
 * DATABASE_URL + SUPABASE_* keep data in Supabase; without them everything is in memory and lost on restart.
 * INVITED_EMAILS (comma separated) decides who may register; WEB_BASE_URL is the public address of the web app.
 * The mailer only prints the reset token to this server's console: no real email is sent yet.
 */
@Module({
  controllers: [AccountsController, SessionsController, RacesController, ShareLinksController, SpectatorController, SpectatorMessagesController, RunnerMessagesController],
  providers: [
    { provide: WEB_BASE_URL, useFactory: () => readConfig().webBaseUrl },
    { provide: PERSISTENCE, useFactory: () => createPersistence(readConfig()) },
    { provide: SessionsService, inject: [PERSISTENCE], useFactory: (p: Persistence) => new SessionsService(p.sessions, randomUUID) },
    {
      provide: ShareLinksService,
      inject: [PERSISTENCE, SessionsService],
      // Race owners are read from the race table directly (RacesService itself needs ShareLinksService).
      useFactory: (p: Persistence, sessions: SessionsService) =>
        new ShareLinksService(p.links, sessions, randomUUID, {}, { getRaceOwner: async (id) => (await p.races.findById(id))?.runnerId }),
    },
    {
      provide: RacesService,
      inject: [PERSISTENCE, SessionsService, ShareLinksService],
      useFactory: (p: Persistence, sessions: SessionsService, links: ShareLinksService) => new RacesService(p.races, sessions, links, randomUUID),
    },
    {
      provide: MessagesService,
      inject: [PERSISTENCE, ShareLinksService, SessionsService, RacesService],
      // Built here, not from SpectatorService (which needs AccountsService, which needs this for its cleaner).
      useFactory: (p: Persistence, links: ShareLinksService, sessions: SessionsService, races: RacesService) => {
        const resolver = new SpectatorService(links, sessions, async () => undefined, races);
        const config = readConfig();
        // Voice recordings in the private bucket "voices" (signed URLs only); memory when Supabase is not set.
        const voices =
          config.supabaseUrl && config.supabaseServiceRoleKey
            ? new SupabaseVoiceStorage({ url: config.supabaseUrl, serviceRoleKey: config.supabaseServiceRoleKey, bucket: config.voiceBucket })
            : new InMemoryVoiceStorage();
        const messages = new MessagesService(p.messages, (token, now) => resolver.resolveTarget(token, now), races, sessions, randomUUID, voices);
        races.onDelete((id, runnerId) => messages.deleteForRace(id, runnerId));
        sessions.onDelete((id, runnerId) => messages.deleteForSession(id, runnerId));
        return messages;
      },
    },
    {
      provide: AccountsService,
      inject: [PERSISTENCE, ShareLinksService, SessionsService, RacesService, MessagesService],
      useFactory: (p: Persistence, links: ShareLinksService, sessions: SessionsService, races: RacesService, messages: MessagesService) =>
        new AccountsService(
          p.accounts,
          new ScryptPasswordHasher(),
          p.avatars,
          new OutboxMailer((line) => console.log(line)),
          [new MessagesCleaner(messages), new ShareLinksCleaner(links), new SessionsCleaner(sessions), new RacesCleaner(races)],
          randomUUID,
          { invitedEmails: readConfig().invitedEmails },
        ),
    },
    {
      provide: SpectatorService,
      inject: [ShareLinksService, SessionsService, AccountsService, RacesService],
      useFactory: (links: ShareLinksService, sessions: SessionsService, accounts: AccountsService, races: RacesService) =>
        new SpectatorService(
          links,
          sessions,
          async (id) => {
            const profile = await accounts.getProfile(id);
            return profile.ok ? profile.profile.displayName : undefined;
          },
          races,
        ),
    },
  ],
})
export class AppModule {}
