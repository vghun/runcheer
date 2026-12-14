import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccountsService } from '../accounts/accounts.service.js';
import { requireAccountId } from '../accounts/http-auth.js';
import { CoachingService } from '../coaching/coaching.service.js';
import { PlanDaysService } from './plan-days.js';
import { TrainingService, type TrainingError } from './training.service.js';

const STATUS: Record<TrainingError, number> = { INVALID_INPUT: 400, NOT_FOUND: 404, LIMIT: 409 };

/** The signed-in Runner's training calendar. */
@Controller('training')
export class TrainingController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(TrainingService) private readonly training: TrainingService,
    @Inject(CoachingService) private readonly coaching: CoachingService,
    @Inject(PlanDaysService) private readonly planDays: PlanDaysService,
  ) {}

  @Get()
  async list(@Req() req: Request, @Query('from') from: unknown, @Query('to') to: unknown, @Res({ passthrough: true }) res: Response) {
    const runnerId = await requireAccountId(this.accounts, req);
    const own = await this.training.list(runnerId, from, to);
    if (!own.ok) return this.reply(res, own);
    // Workouts from coaches' groups, with the Runner's own status (read-only content).
    return {
      ...own,
      assigned: await this.coaching.assignedTo(runnerId, from as string, to as string),
      // Days the Runner pasted for themself (API from 14/12/2026).
      personal: await this.planDays.list(runnerId, from as string, to as string),
    };
  }

  /** `{days: PlanDay[], replace?}`: the Runner's own pasted plan (read by geo-core `parsePlan` on web and app). */
  @Post('plan')
  async addPlan(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.planDays.add(await requireAccountId(this.accounts, req), body, Date.now()));
  }

  @Patch('plan/:id')
  async updatePlanDay(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.planDays.update(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }

  @Delete('plan/:id')
  @HttpCode(200)
  async removePlanDay(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.planDays.delete(await requireAccountId(this.accounts, req), id));
  }

  @Post()
  async create(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.training.create(await requireAccountId(this.accounts, req), body, Date.now()));
  }

  @Patch(':id')
  async update(@Req() req: Request, @Param('id') id: string, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.training.update(await requireAccountId(this.accounts, req), id, body, Date.now()));
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(@Req() req: Request, @Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return this.reply(res, await this.training.delete(await requireAccountId(this.accounts, req), id));
  }

  private reply<T extends object>(res: Response, result: ({ ok: true } & T) | { ok: false; error: TrainingError; message: string }) {
    if (result.ok) return result;
    res.status(STATUS[result.error]);
    return { error: result.error, message: result.message };
  }
}
