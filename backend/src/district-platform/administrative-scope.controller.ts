import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DistrictPlatformService } from './district-platform.service';

@Controller('administration/scope')
@UseGuards(JwtAuthGuard)
export class AdministrativeScopeController {
  constructor(private readonly service: DistrictPlatformService) {}

  @Get('me')
  getMyScope(@Req() req: any) {
    const roleNames = [...(req.user?.roles || []), ...(req.user?.platformRoles || [])].map((role: string) => String(role).replace(/[^a-z0-9]/gi, '').toUpperCase());
    if (req.user?.isSuperAdmin || roleNames.includes('SUPERADMIN')) return { assignments: [], delegations: [], isNationalAdmin: true };
    return this.service.resolveAdministrativeScope(req.user.id);
  }
}
