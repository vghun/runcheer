import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { AccountsController } from './accounts/accounts.controller.js';
import { AccountsService } from './accounts/accounts.service.js';
import { appendFileSync } from 'node:fs';
import { OutboxMailer } from './accounts/in-memory.js';
import { SmtpMailer } from './accounts/smtp-mailer.js';
import type { Mailer } from './accounts/types.js';
import { ScryptPasswordHasher } from './accounts/password.js';
import { ShareLinksCleaner } from './accounts/share-links-cleaner.js';
import { readConfig, resolveOtpSecret, type AppConfig } from './config.js';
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
import { CoachingCleaner, CoachingService } from './coaching/index.js';
import { CoachController, MemberController } from './coaching/coaching.controller.js';
import { PlanDaysService, TrainingCleaner, TrainingService } from './training/index.js';
import { TrainingController } from './training/training.controller.js';
import { FollowsCleaner, FollowsService } from './follows/index.js';
import { FollowsController } from './follows/follows.controller.js';
import { SignaturesCleaner, SignaturesService } from './signatures/index.js';
import { RunnerSignaturesController, SpectatorSignatureController } from './signatures/signatures.controller.js';

const PERSISTENCE = Symbol('PERSISTENCE');

function createMailer(config: AppConfig): Mailer {
  if (config.gmailUser && config.gmailAppPassword) return new SmtpMailer({ user: config.gmailUser, appPassword: config.gmailAppPassword });
  // Local browser tests with the in-memory API only: codes go to a file the test reads. Never with a database.
  const file = !config.databaseUrl ? process.env['DEV_OUTBOX_FILE'] : undefined;
  return new OutboxMailer((line) => console.warn(line), file ? (line) => appendFileSync(file, `${line}\n`) : undefined);
}

/**
 * Wiring. Settings come from the environment (apps/api/.env, see .env.example), read when the app starts:
 * DATABASE_URL + SUPABASE_* keep data in Supabase; without them everything is in memory and lost on restart.
 * WEB_BASE_URL is the public address of the web app. GMAIL_USER + GMAIL_APP_PASSWORD send the emailed codes;
 * without them no email goes out (the console says so, without the code). OTP_SECRET keys the code hashes.
 */
@Module({
  controllers: [AccountsController, SessionsController, RacesController, ShareLinksController, SpectatorController, SpectatorMessagesController, RunnerMessagesController, TrainingController, CoachController, MemberController, FollowsController, SpectatorSignatureController, RunnerSignaturesController],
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
    { provide: TrainingService, inject: [PERSISTENCE], useFactory: (p: Persistence) => new TrainingService(p.training, randomUUID) },
    { provide: PlanDaysService, inject: [PERSISTENCE], useFactory: (p: Persistence) => new PlanDaysService(p.planDays, randomUUID) },
    {
      provide: CoachingService,
      inject: [PERSISTENCE],
      // Names and failed-code counts come from the account tables directly (AccountsService needs this for its cleaner).
      useFactory: (p: Persistence) =>
        new CoachingService(
          p.coaching,
          async (id) => (await p.accounts.findAccountById(id))?.displayName,
          { record: (key, at) => p.accounts.recordAttempt(key, at), since: (key, since) => p.accounts.attemptsSince(key, since) },
          randomUUID,
        ),
    },
    {
      provide: FollowsService,
      inject: [PERSISTENCE],
      // Names and photo flags come from the account table directly (AccountsService needs this for its cleaner).
      useFactory: (p: Persistence) =>
        new FollowsService(
          p.follows,
          async (id) => {
            const a = await p.accounts.findAccountById(id);
            return a && { displayName: a.displayName, hasAvatar: Boolean(a.avatar), hasCover: Boolean(a.cover), ...(a.cover ? { coverUpdatedAt: a.cover.updatedAt } : {}) };
          },
          { record: (key, at) => p.accounts.recordAttempt(key, at), since: (key, since) => p.accounts.attemptsSince(key, since) },
        ),
    },
    {
      provide: SignaturesService,
      inject: [PERSISTENCE, ShareLinksService, SessionsService, RacesService],
      // Built here, not from SpectatorService (which needs AccountsService, which needs this for its cleaner).
      useFactory: (p: Persistence, links: ShareLinksService, sessions: SessionsService, races: RacesService) => {
        const resolver = new SpectatorService(links, sessions, async () => undefined, races);
        const signatures = new SignaturesService(
          p.signatures,
          (token, now) => resolver.resolveTarget(token, now),
          races,
          { record: (key, at) => p.accounts.recordAttempt(key, at), since: (key, since) => p.accounts.attemptsSince(key, since) },
          randomUUID,
        );
        races.onDelete((id) => signatures.deleteForRace(id));
        return signatures;
      },
    },
    {
      provide: AccountsService,
      inject: [PERSISTENCE, ShareLinksService, SessionsService, RacesService, MessagesService, TrainingService, CoachingService, FollowsService, PlanDaysService, SignaturesService],
      useFactory: (p: Persistence, links: ShareLinksService, sessions: SessionsService, races: RacesService, messages: MessagesService, training: TrainingService, coaching: CoachingService, follows: FollowsService, planDays: PlanDaysService, signatures: SignaturesService) =>
        new AccountsService(
          p.accounts,
          new ScryptPasswordHasher(),
          p.avatars,
          createMailer(readConfig()),
          [new MessagesCleaner(messages), new ShareLinksCleaner(links), new SessionsCleaner(sessions), new RacesCleaner(races), new TrainingCleaner(training, planDays), new CoachingCleaner(coaching), new FollowsCleaner(follows), new SignaturesCleaner(signatures)],
          randomUUID,
          resolveOtpSecret(readConfig()),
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
