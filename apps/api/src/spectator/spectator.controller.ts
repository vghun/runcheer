import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SpectatorService } from './spectator.service.js';

/** No sign-in: the token in the address is the permission. */
@Controller('spectator')
export class SpectatorController {
  constructor(@Inject(SpectatorService) private readonly spectator: SpectatorService) {}

  @Get(':token')
  async snapshot(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    // Live positions must never be cached by a browser or proxy.
    res.setHeader('Cache-Control', 'no-store');
    const result = await this.spectator.snapshotForToken(token, Date.now());
    if (!result.ok) {
      res.status(404);
      return { message: result.message };
    }
    return result.snapshot;
  }
}
