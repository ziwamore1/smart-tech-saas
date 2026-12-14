import { Body, Controller, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { DistrictPlatformService } from './district-platform.service';
import { UpdateOrganisationBrandingDto } from './dto/office.dto';

@Controller('administration/organisations')
@UseGuards(JwtAuthGuard)
export class AdministrativeBrandingController {
  constructor(private readonly service: DistrictPlatformService) {}

  @Patch(':organisationId/branding')
  updateBranding(@Param('organisationId') organisationId: string, @Body() dto: UpdateOrganisationBrandingDto, @Req() req: any) {
    const roleNames = [...(req.user?.roles || []), ...(req.user?.platformRoles || [])].map((role: string) => role.replace(/[^a-z0-9]/gi, '').toUpperCase());
    const isSuperAdmin = roleNames.includes('SUPERADMIN');
    return this.service.updateOrganisationBranding(organisationId, dto, { id: req.user?.id, ip: req.ip, userAgent: req.headers?.['user-agent'] }, !isSuperAdmin);
  }
}
