import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './create-app.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

/** One Nest app per function instance, built on the first request and reused by the next ones (Vercel). */
let ready: Promise<Handler> | undefined;

function boot(): Promise<Handler> {
  ready ??= createApp()
    .then(async (app) => {
      await app.init();
      return app.getHttpAdapter().getInstance() as Handler;
    })
    .catch((error: unknown) => {
      ready = undefined; // let the next request try again (e.g. the database was briefly unreachable)
      throw error;
    });
  return ready;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await boot();
  app(req, res);
}
