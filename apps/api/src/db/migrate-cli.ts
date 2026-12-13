import { createPgDatabase } from './db.js';
import { runMigrations } from './migrate.js';
import { SupabaseAvatarStorage } from '../accounts/supabase-storage.js';
import { loadEnvFiles, readConfig } from '../config.js';

/** `pnpm --filter @runcheer/api db:migrate`: creates the tables and (when Supabase keys are set) the private buckets for avatars and voice recordings. */
async function main() {
  loadEnvFiles();
  const config = readConfig();
  if (!config.databaseUrl) {
    console.error('Thiếu DATABASE_URL trong apps/api/.env (xem .env.example).');
    process.exit(1);
  }
  const db = createPgDatabase({ connectionString: config.databaseUrl, sslCaPath: config.databaseSslCa });
  try {
    const applied = await runMigrations(db);
    console.log(applied.length ? `Đã áp dụng: ${applied.join(', ')}` : 'Cơ sở dữ liệu đã ở phiên bản mới nhất.');
  } finally {
    await db.close();
  }
  if (config.supabaseUrl && config.supabaseServiceRoleKey) {
    const storage = new SupabaseAvatarStorage({ url: config.supabaseUrl, serviceRoleKey: config.supabaseServiceRoleKey, bucket: config.avatarBucket });
    console.log(`Bucket riêng tư "${config.avatarBucket}": ${await storage.ensureBucket()}`);
    const voices = new SupabaseAvatarStorage({ url: config.supabaseUrl, serviceRoleKey: config.supabaseServiceRoleKey, bucket: config.voiceBucket });
    console.log(`Bucket riêng tư "${config.voiceBucket}": ${await voices.ensureBucket()}`);
  } else {
    console.log('Chưa có SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY: bỏ qua bước tạo bucket ảnh đại diện.');
  }
}
void main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
