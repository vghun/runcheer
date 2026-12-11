import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { loadEnvFiles } from './config.js';

async function bootstrap() {
  // Before the app is built: the modules read their settings from process.env.
  loadEnvFiles();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: true });
  // Avatar upload sends raw bytes; a little above the 2 MB rule so the service gives the Vietnamese message.
  // A route with thousands of points is far above the 100 kB default for JSON.
  app.useBodyParser('json', { limit: '8mb' });
  app.useBodyParser('raw', { type: 'application/octet-stream', limit: '3mb' });
  app.enableCors({ origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','), methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
