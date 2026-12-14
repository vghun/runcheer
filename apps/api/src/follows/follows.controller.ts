import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { RacesService } from '../races/races.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { WEB_BASE_URL } from '../share-links/share-links.controller.js';
import { FollowsService, type FollowsError } from './follows.service.js';
import { personRun } from './person-run.js';

const STATUS: Record<FollowsError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, LIMIT: 409, TOO_MANY_TRIES: 429 };
const NOT_FOUND = { error: 'NOT_FOUND', message: 'Không tìm thấy người này.' };

type Result = ({ ok: true } & object) | { ok: false; error: FollowsError; message: string };

function reply<T extends Result>(res: Response, result: T) {
  if (result.ok) {
    const { ok: _ok, ...rest } = result;
    return rest;
  }
  res.status(STATUS[result.error]);
  return { error: result.error, message: result.message };
}

/**
 * Following each other. Every read of another Runner goes through `FollowsService.canView` (oneself or an accepted
 * follow); anyone else gets the same 404 as for an account that does not exist. Never the email, never heart rate.
 */
@Controller()
export class FollowsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(FollowsService) private readonly follows: FollowsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(RacesService) private readonly races: RacesService,
    @Inject(WEB_BASE_URL) private readonly webBaseUrl: string,
  ) {}

  private me(req: Request) {
    return requireAccountId(this.accounts, req);
  }

  private withUrl(r: Awaited<ReturnType<FollowsService['myCode']>>) {
    return r.ok ? { ...r, url: `${this.webBaseUrl.replace(/\/$/, '')}/u/${r.code}` } : r;
  }

  /** The Runner's own profile code and link (`/u/<code>`), made on first use. */
  @Get('me/profile-code')
  async myCode(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return reply(res, this.withUrl(await this.follows.myCode(await this.me(req))));
  }

  /** A new code: the old link stops working; people already following stay. */
  @Post('me/profile-code')
  @HttpCode(200)
  async renewCode(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return reply(res, this.withUrl(await this.follows.renewCode(await this.me(req))));
  }

  @Get('people/code/:code')
  async preview(@Req() req: Request, @Param('code') code: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.follows.previewCode(await this.me(req), code, Date.now()));
  }

  @Get('follows')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.follows.list(await this.me(req)));
  }

  /** Body `{ code }`: asks to follow the owner of the code. */
  @Post('follows')
  @HttpCode(200)
  async request(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.follows.request(await this.me(req), body, Date.now()));
  }

  /** Cancels the Runner's request, or stops following. */
  @Delete('follows/:userId')
  @HttpCode(200)
  async unfollow(@Req() req: Request, @Param('userId') userId: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.follows.unfollow(await this.me(req), userId));
  }

  @Post('follows/requests/:userId/accept')
  @HttpCode(200)
  async accept(@Req() req: Request, @Param('userId') userId: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.follows.accept(await this.me(req), userId, Date.now()));
  }

  /** Declines a request or removes a follower. */
  @Delete('follows/followers/:userId')
  @HttpCode(200)
  async removeFollower(@Req() req: Request, @Param('userId') userId: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.follows.removeFollower(await this.me(req), userId));
  }

  /** Name, photos (flags), counts, and the finished runs (newest first). */
  @Get('people/:id')
  async person(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const viewer = await this.me(req);
    const profile = await this.follows.profile(viewer, id);
    if (!profile.ok) return reply(res, profile);
    const sessions = (await this.sessions.listForRunner(id)).filter((s) => s.status === 'ENDED').sort((a, b) => b.startedAt - a.startedAt);
    return { person: profile.person, sessions };
  }

  @Get('people/:id/avatar')
  async avatar(@Req() req: Request, @Param('id') id: string, @Res() res: Response) {
    const ok = await this.follows.canView(await this.me(req), id);
    return this.sendImage(res, ok ? await this.accounts.getAvatar(id) : undefined);
  }

  @Get('people/:id/cover')
  async cover(@Req() req: Request, @Param('id') id: string, @Res() res: Response) {
    const ok = await this.follows.canView(await this.me(req), id);
    return this.sendImage(res, ok ? await this.accounts.getCover(id) : undefined);
  }

  @Get('people/:id/sessions/:sid/result')
  async result(@Req() req: Request, @Param('id') id: string, @Param('sid') sid: string, @Res({ passthrough: true }) res: Response) {
    const run = await personRun(this.follows, this.sessions, this.races, await this.me(req), id, sid);
    return run ?? this.notFound(res);
  }

  private notFound(res: Response) {
    res.status(404);
    return NOT_FOUND;
  }

  private sendImage(res: Response, image: { bytes: Uint8Array; contentType: string } | undefined) {
    if (!image) return void res.status(404).json(NOT_FOUND);
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(Buffer.from(image.bytes));
  }
}

