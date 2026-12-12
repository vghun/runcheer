import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { ShareLinksService } from './share-links.service.js';
import { buildShareUrl } from './token.js';
import type { ShareScope } from './types.js';

export const WEB_BASE_URL = Symbol('WEB_BASE_URL');

function parseScope(raw: unknown): ShareScope | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const scope = raw as Record<string, unknown>;
  if (scope['kind'] === 'ALL_SESSIONS') return { kind: 'ALL_SESSIONS' };
  if (scope['kind'] === 'SESSION' && typeof scope['sessionId'] === 'string' && scope['sessionId']) {
    return { kind: 'SESSION', sessionId: scope['sessionId'] };
  }
  if (scope['kind'] === 'RACE' && typeof scope['raceId'] === 'string' && scope['raceId']) {
    return { kind: 'RACE', raceId: scope['raceId'] };
  }
  return undefined;
}

/**
 * Runner side of FR-051. The link text (`url`) is returned only when a link is created or regenerated:
 * the server keeps just the hash, so it can never show the link again.
 */
@Controller('share-links')
export class ShareLinksController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(ShareLinksService) private readonly links: ShareLinksService,
    @Inject(WEB_BASE_URL) private readonly webBaseUrl: string,
  ) {}

  @Get()
  async list(@Req() req: Request) {
    return { links: await this.links.listLinks(await requireAccountId(this.accounts, req)) };
  }

  @Post()
  async create(@Req() req: Request, @Body() body: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    const runnerId = await requireAccountId(this.accounts, req);
    const scope = parseScope(body?.['scope']);
    if (!scope) {
      res.status(400);
      return { error: 'INVALID_INPUT', message: 'Phạm vi chia sẻ không hợp lệ.' };
    }
    const result = await this.links.createLink(runnerId, scope, Date.now());
    if (!result.ok) {
      res.status(404);
      return { error: result.reason, message: result.message };
    }
    return { link: result.link, url: buildShareUrl(this.webBaseUrl, result.token) };
  }

  @Post(':id/revoke')
  @HttpCode(200)
  async revoke(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.links.revokeLink(await requireAccountId(this.accounts, req), id, Date.now());
    if (!result.ok) {
      res.status(404);
      return { error: result.reason, message: result.message };
    }
    return { link: result.link };
  }

  /** Removes the link from the list; it stops working at once. */
  @Delete(':id')
  @HttpCode(200)
  async remove(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.links.deleteLink(await requireAccountId(this.accounts, req), id);
    if (!result.ok) {
      res.status(404);
      return { error: result.reason, message: result.message };
    }
    return { ok: true };
  }

  /** Revokes the old link and issues a new one. */
  @Post(':id/regenerate')
  async regenerate(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const result = await this.links.regenerateLink(await requireAccountId(this.accounts, req), id, Date.now());
    if (!result.ok) {
      res.status(404);
      return { error: result.reason, message: result.message };
    }
    return { link: result.link, url: buildShareUrl(this.webBaseUrl, result.token) };
  }
}
