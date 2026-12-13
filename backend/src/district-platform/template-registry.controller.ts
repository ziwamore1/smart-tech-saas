import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  CreateInstitutionalReportDefinitionDto,
  CreateInstitutionalReportVersionDto,
  CreateReportingScheduleDto,
  CreateWorkflowDefinitionDto,
  CreateWorkflowVersionDto,
} from './dto/template-registry.dto';
import { TemplateRegistryService } from './template-registry.service';

@Controller('administration/templates')
@UseGuards(JwtAuthGuard, RolesGuard)
export class TemplateRegistryController {
  constructor(private readonly service: TemplateRegistryService) {}

  @Get('reports')
  listReportDefinitions() {
    return this.service.listReportDefinitions();
  }

  @Get('reports/:code')
  getReportDefinition(@Param('code') code: string) {
    return this.service.getReportDefinition(code);
  }

  @Post('reports')
  @Roles('SuperAdmin')
  createReportDefinition(
    @Body() dto: CreateInstitutionalReportDefinitionDto,
    @Req() req: any,
  ) {
    return this.service.createReportDefinition(dto, this.actor(req));
  }

  @Post('reports/:code/versions')
  @Roles('SuperAdmin')
  createReportVersion(
    @Param('code') code: string,
    @Body() dto: CreateInstitutionalReportVersionDto,
    @Req() req: any,
  ) {
    return this.service.createReportVersion(code, dto, this.actor(req));
  }

  @Patch('report-versions/:versionId/publish')
  @Roles('SuperAdmin')
  publishReportVersion(@Param('versionId') versionId: string, @Req() req: any) {
    return this.service.publishReportVersion(versionId, this.actor(req));
  }

  @Get('reports/:code/schedules')
  listReportSchedules(@Param('code') code: string) {
    return this.service.listReportSchedules(code);
  }

  @Post('report-versions/:versionId/schedules')
  @Roles('SuperAdmin')
  createReportSchedule(
    @Param('versionId') versionId: string,
    @Body() dto: CreateReportingScheduleDto,
    @Req() req: any,
  ) {
    return this.service.createReportSchedule(versionId, dto, this.actor(req));
  }

  @Get('workflows')
  listWorkflowDefinitions() {
    return this.service.listWorkflowDefinitions();
  }

  @Get('workflows/:code')
  getWorkflowDefinition(@Param('code') code: string) {
    return this.service.getWorkflowDefinition(code);
  }

  @Post('workflows')
  @Roles('SuperAdmin')
  createWorkflowDefinition(
    @Body() dto: CreateWorkflowDefinitionDto,
    @Req() req: any,
  ) {
    return this.service.createWorkflowDefinition(dto, this.actor(req));
  }

  @Post('workflows/:code/versions')
  @Roles('SuperAdmin')
  createWorkflowVersion(
    @Param('code') code: string,
    @Body() dto: CreateWorkflowVersionDto,
    @Req() req: any,
  ) {
    return this.service.createWorkflowVersion(code, dto, this.actor(req));
  }

  @Patch('workflow-versions/:versionId/publish')
  @Roles('SuperAdmin')
  publishWorkflowVersion(@Param('versionId') versionId: string, @Req() req: any) {
    return this.service.publishWorkflowVersion(versionId, this.actor(req));
  }

  private actor(req: any) {
    return {
      id: req.user.id,
      isSuperAdmin: req.user.isSuperAdmin,
      ip: req.ip,
      userAgent: req.headers?.['user-agent'],
    };
  }
}
