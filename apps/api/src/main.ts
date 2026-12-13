import { loadEnvFiles } from './config.js';
import { createApp } from './create-app.js';

async function bootstrap() {
  // Before the app is built: the modules read their settings from process.env.
  loadEnvFiles();
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
