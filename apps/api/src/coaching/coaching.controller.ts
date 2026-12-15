import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { CoachingService, type CoachingError } from './coaching.service.js';

const STATUS: Record<CoachingError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, LIMIT: 409, TOO_MANY_TRIES: 429 };

type Result = ({ ok: true } & object) | { ok: false; error: CoachingError; message: string };

function reply<T extends Result>(res: Response, result: T) {
  if (result.ok) return result;
  res.status(STATUS[result.error]);
  return { error: result.error, message: result.message };
}

/** Groups the signed-in account coaches. */
@Controller('coach')
export class CoachController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CoachingService) private readonly coaching: CoachingService,
  ) {}

  private me(req: Request) {
    return requireAccountId(this.accounts, req);
  }

  @Get('groups')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.listGroups(await this.me(req)));
  }

  /** Members' replies newer than `after` (ms), for the coach's phone notifications. */
  @Get('feedback')
  async feedback(@Req() req: Request, @Query('after') after: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.coachFeedback(await this.me(req), after, Date.now()));
  }

  @Post('groups')
  async create(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.createGroup(await this.me(req), body, Date.now()));
  }

  @Get('groups/:id')
  async detail(@Req() req: Request, @Param('id') id: string, @Query('from') from: unknown, @Query('to') to: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.groupDetail(await this.me(req), id, from, to));
  }

  @Patch('groups/:id')
  async rename(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.renameGroup(await this.me(req), id, body, Date.now()));
  }

  @Delete('groups/:id')
  @HttpCode(200)
  async remove(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.deleteGroup(await this.me(req), id));
  }

  @Post('groups/:id/code')
  @HttpCode(200)
  async renewCode(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.renewCode(await this.me(req), id, Date.now()));
  }

  @Delete('groups/:id/members/:runnerId')
  @HttpCode(200)
  async removeMember(@Req() req: Request, @Param('id') id: string, @Param('runnerId') runnerId: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.removeMember(await this.me(req), id, runnerId));
  }

  @Post('groups/:id/plan')
  async plan(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.assignPlan(await this.me(req), id, body, Date.now()));
  }

  @Post('groups/:id/copy-week')
  async copyWeek(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.copyWeek(await this.me(req), id, body, Date.now()));
  }

  @Patch('assignments/:id')
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.updateAssignment(await this.me(req), id, body, Date.now()));
  }

  @Delete('assignments/:id')
  @HttpCode(200)
  async removeAssignment(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.deleteAssignment(await this.me(req), id));
  }
}

/** Groups the signed-in account joined. */
@Controller()
export class MemberController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CoachingService) private readonly coaching: CoachingService,
  ) {}

  @Get('groups')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.myGroups(await requireAccountId(this.accounts, req)));
  }

  @Get('groups/join/:code')
  async preview(@Req() req: Request, @Param('code') code: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.previewCode(await requireAccountId(this.accounts, req), code, Date.now()));
  }

  @Post('groups/join')
  @HttpCode(200)
  async join(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.join(await requireAccountId(this.accounts, req), body, Date.now()));
  }

  @Delete('groups/:id/membership')
  @HttpCode(200)
  async leave(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.leave(await requireAccountId(this.accounts, req), id));
  }

  @Patch('assignments/:id/me')
  async mine(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return reply(res, await this.coaching.updateMyStatus(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }
}
