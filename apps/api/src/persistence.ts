import { InMemoryAccountRepository, InMemoryAvatarStorage } from './accounts/in-memory.js';
import { PgAccountRepository } from './accounts/pg-repository.js';
import { SupabaseAvatarStorage } from './accounts/supabase-storage.js';
import type { AccountRepository, AvatarStorage } from './accounts/types.js';
import type { AppConfig } from './config.js';
import { createPgDatabase } from './db/db.js';
import { InMemoryMessageRepository } from './messages/in-memory.js';
import { PgMessageRepository } from './messages/pg-repository.js';
import type { MessageRepository } from './messages/types.js';
import { InMemoryRaceRepository } from './races/in-memory.js';
import { PgRaceRepository } from './races/pg-repository.js';
import type { RaceRepository } from './races/types.js';
import { InMemorySessionRepository } from './sessions/in-memory.js';
import { PgSessionRepository } from './sessions/pg-repository.js';
import type { SessionRepository } from './sessions/types.js';
import { InMemoryShareLinkRepository } from './share-links/in-memory-repository.js';
import { PgShareLinkRepository } from './share-links/pg-repository.js';
import type { ShareLinkRepository } from './share-links/types.js';
import { InMemoryCoachingRepository } from './coaching/in-memory.js';
import { PgCoachingRepository } from './coaching/pg-repository.js';
import type { CoachingRepository } from './coaching/types.js';
import { InMemoryTrainingRepository } from './training/in-memory.js';
import { PgTrainingRepository } from './training/pg-repository.js';
import type { TrainingRepository } from './training/types.js';
import { InMemoryPlanDaysRepository, type PlanDaysRepository } from './training/plan-days.js';
import { PgPlanDaysRepository } from './training/plan-days-pg.js';
import { InMemoryFollowsRepository } from './follows/in-memory.js';
import { PgFollowsRepository } from './follows/pg-repository.js';
import type { FollowsRepository } from './follows/types.js';
import { InMemoryCertificateRepository } from './certificates/in-memory.js';
import { PgCertificateRepository } from './certificates/pg-repository.js';
import type { CertificateRepository } from './certificates/types.js';

export interface Persistence {
  accounts: AccountRepository;
  links: ShareLinkRepository;
  sessions: SessionRepository;
  races: RaceRepository;
  messages: MessageRepository;
  training: TrainingRepository;
  /** Personal plan pasted by the Runner (migration 011). */
  planDays: PlanDaysRepository;
  coaching: CoachingRepository;
  follows: FollowsRepository;
  /** Certificates (migration 013). */
  certificates: CertificateRepository;
  avatars: AvatarStorage;
  /** Where data lives, for the start-up message. */
  description: string;
  /** Called on shutdown (Nest). */
  onModuleDestroy(): Promise<void>;
}

/**
 * Supabase when DATABASE_URL is set; otherwise memory, which loses everything on restart (local tryout only).
 * Avatars go to Supabase Storage when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set, else to memory.
 */
export async function createPersistence(config: AppConfig, log: (line: string) => void = console.log): Promise<Persistence> {
  const avatars: AvatarStorage =
    config.supabaseUrl && config.supabaseServiceRoleKey
      ? new SupabaseAvatarStorage({ url: config.supabaseUrl, serviceRoleKey: config.supabaseServiceRoleKey, bucket: config.avatarBucket })
      : new InMemoryAvatarStorage();
  const avatarNote = config.supabaseUrl && config.supabaseServiceRoleKey ? `ảnh đại diện: Supabase Storage "${config.avatarBucket}"` : 'ảnh đại diện: BỘ NHỚ (mất khi khởi động lại)';

  if (!config.databaseUrl) {
    const description = `dữ liệu: BỘ NHỚ, mất khi khởi động lại (chưa đặt DATABASE_URL); ${avatarNote}`;
    log(`[lưu trữ] ${description}`);
    return {
      accounts: new InMemoryAccountRepository(),
      links: new InMemoryShareLinkRepository(),
      sessions: new InMemorySessionRepository(),
      races: new InMemoryRaceRepository(),
      messages: new InMemoryMessageRepository(),
      training: new InMemoryTrainingRepository(),
      planDays: new InMemoryPlanDaysRepository(),
      coaching: new InMemoryCoachingRepository(),
      follows: new InMemoryFollowsRepository(),
      certificates: new InMemoryCertificateRepository(),
      avatars,
      description,
      onModuleDestroy: async () => undefined,
    };
  }

  const db = createPgDatabase({ connectionString: config.databaseUrl, sslCaPath: config.databaseSslCa, poolMax: config.databasePoolMax });
  try {
    await db.query('select 1 from accounts limit 1');
  } catch (error) {
    await db.close();
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Không dùng được cơ sở dữ liệu (${reason}). Nếu chưa tạo bảng, chạy: pnpm --filter @runcheer/api db:migrate`);
  }
  const description = `dữ liệu: Postgres (Supabase); ${avatarNote}`;
  log(`[lưu trữ] ${description}`);
  return {
    accounts: new PgAccountRepository(db),
    links: new PgShareLinkRepository(db),
    sessions: new PgSessionRepository(db),
    races: new PgRaceRepository(db),
    messages: new PgMessageRepository(db),
    training: new PgTrainingRepository(db),
    planDays: new PgPlanDaysRepository(db),
    coaching: new PgCoachingRepository(db),
    follows: new PgFollowsRepository(db),
    certificates: new PgCertificateRepository(db),
    avatars,
    description,
    onModuleDestroy: () => db.close(),
  };
}
