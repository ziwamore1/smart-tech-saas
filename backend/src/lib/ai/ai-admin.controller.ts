import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { AiClient } from './client';

@Controller('admin/ai')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD')
export class AiAdminController {
  constructor(private readonly ai: AiClient) {}

  @Get('status')
  status(@Req() req: any) {
    return this.ai.getStatus(req.user.schoolId);
  }
}
