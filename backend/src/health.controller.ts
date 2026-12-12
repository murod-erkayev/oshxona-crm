import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser, TgAuthGuard } from './auth/tg-auth.guard';
import { Roles } from './auth/roles';
import { TgUser } from './auth/telegram-auth';

@Controller()
export class HealthController {
  @Get('health')
  health() {
    return { ok: true, time: new Date().toISOString() };
  }

  /** Frontend birinchi ochilganda kim kirganini bilish uchun */
  @Get('me')
  @UseGuards(TgAuthGuard)
  @Roles('kassir', 'oshpaz')
  me(@CurrentUser() user: TgUser) {
    return user;
  }
}
