import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { parseOrigins } from './config.js';

/**
 * Builds the Nest app with the settings both hosts share: a local/long-running server (`main.ts`) and the
 * Vercel function (`serverless.ts`).
 */
export async function createApp(): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: true });
  // Behind a proxy (Vercel, Render): read the client's IP from X-Forwarded-For, for rate limits.
  app.set('trust proxy', true);
  // A route with thousands of points is far above the 100 kB default for JSON. Vercel refuses request bodies
  // above 4.5 MB, so the API stops a little before and answers in Vietnamese.
  app.useBodyParser('json', { limit: '4mb' });
  // Avatar upload sends raw bytes; a little above the 2 MB rule so the service gives the Vietnamese message.
  app.useBodyParser('raw', { type: 'application/octet-stream', limit: '3mb' });
  const origins = parseOrigins(process.env.WEB_ORIGIN);
  console.log(`[CORS] web được gọi API: ${origins.join(', ')}`);
  app.enableCors({ origin: origins, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] });
  return app;
}
