import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { DistrictPlatformService } from './district-platform.service';
import { AssignSchoolDto, CreateCountryDto, CreateDistrictDto, CreateProvinceDto, CreateZoneDto } from './dto/geography.dto';
import { CreateDeskDto, CreateOfficeDto, CreateOfficerAccountDto, CreateOfficerAssignmentDto, CreateOrganisationDto } from './dto/office.dto';

@Controller('administration')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SuperAdmin')
export class DistrictPlatformController {
  constructor(private readonly service: DistrictPlatformService) {}

  @Get('organisations')
  listOrganisations() { return this.service.listOrganisations(); }

  @Post('organisations')
  createOrganisation(@Body() dto: CreateOrganisationDto, @Req() req: any) { return this.service.createOrganisation(dto, this.actor(req)); }

  @Get('offices')
  listOffices(@Query('organisationId') organisationId?: string) { return this.service.listOffices(organisationId); }

  @Post('offices')
  createOffice(@Body() dto: CreateOfficeDto, @Req() req: any) { return this.service.createOffice(dto, this.actor(req)); }

  @Post('desks')
  createDesk(@Body() dto: CreateDeskDto, @Req() req: any) { return this.service.createDesk(dto, this.actor(req)); }

  @Post('officer-assignments')
  assignOfficer(@Body() dto: CreateOfficerAssignmentDto, @Req() req: any) { return this.service.assignOfficer(dto, this.actor(req)); }

  @Get('officer-assignments')
  listOfficerAssignments() { return this.service.listOfficerAssignments(); }

  @Post('officer-accounts')
  createOfficerAccount(@Body() dto: CreateOfficerAccountDto, @Req() req: any) { return this.service.createOfficerAccount(dto, this.actor(req)); }

  @Get('geography/countries')
  listCountries() { return this.service.listCountries(); }

  @Post('geography/countries')
  createCountry(@Body() dto: CreateCountryDto, @Req() req: any) { return this.service.createCountry(dto, this.actor(req)); }

  @Get('geography/provinces')
  listProvinces(@Query('countryId') countryId?: string) { return this.service.listProvinces(countryId); }

  @Post('geography/provinces')
  createProvince(@Body() dto: CreateProvinceDto, @Req() req: any) { return this.service.createProvince(dto, this.actor(req)); }

  @Get('geography/districts')
  listDistricts(@Query('provinceId') provinceId?: string) { return this.service.listDistricts(provinceId); }

  @Post('geography/districts')
  createDistrict(@Body() dto: CreateDistrictDto, @Req() req: any) { return this.service.createDistrict(dto, this.actor(req)); }

  @Get('geography/zones')
  listZones(@Query('districtId') districtId?: string) { return this.service.listZones(districtId); }

  @Post('geography/zones')
  createZone(@Body() dto: CreateZoneDto, @Req() req: any) { return this.service.createZone(dto, this.actor(req)); }

  @Get('registry/schools')
  @Roles('SuperAdmin', 'PROVINCIAL_OFFICER', 'DISTRICT_OFFICER')
  listSchools(
    @Query('districtId') districtId?: string,
    @Query('provinceId') provinceId?: string,
    @Query('page', new ParseIntPipe({ optional: true })) page = 1,
    @Query('pageSize', new ParseIntPipe({ optional: true })) pageSize = 25,
    @Req() req: any,
  ) {
    const roleNames = [...(req.user?.roles || []), ...(req.user?.platformRoles || [])].map((role: string) => String(role).replace(/[^a-z0-9]/gi, '').toUpperCase());
    const isSuperAdmin = Boolean(req.user?.isSuperAdmin || roleNames.includes('SUPERADMIN'));
    return this.service.listSchoolRegistry({ districtId, provinceId, page: Math.max(1, page), pageSize: Math.min(100, Math.max(1, pageSize)) }, req.user?.id, isSuperAdmin);
  }

  @Get('registry/schools/:schoolId')
  getSchool(@Param('schoolId') schoolId: string) { return this.service.getSchoolRegistry(schoolId); }

  @Post('registry/schools/:schoolId/assignments')
  assignSchool(@Param('schoolId') schoolId: string, @Body() dto: AssignSchoolDto, @Req() req: any) {
    return this.service.assignSchool(schoolId, dto, this.actor(req));
  }

  private actor(req: any) {
    return { id: req.user?.id, ip: req.ip, userAgent: req.headers?.['user-agent'] };
  }
}
