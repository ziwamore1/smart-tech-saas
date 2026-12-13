import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DistrictPlatformService } from './district-platform.service';

@Controller('administration/scope')
@UseGuards(JwtAuthGuard)
export class AdministrativeScopeController {
  constructor(private readonly service: DistrictPlatformService) {}

  @Get('me')
  getMyScope(@Req() req: any) {
    return this.service.resolveAdministrativeScope(req.user.id);
  }
}
