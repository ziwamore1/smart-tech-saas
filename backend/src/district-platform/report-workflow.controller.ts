import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  CreateInstitutionalReportRequestDto,
  GenerateReportRequestTargetsDto,
  ReviewReportTargetDto,
  SaveReportDraftDto,
  SubmitReportTargetDto,
} from './dto/report-workflow.dto';
import { ReportWorkflowService } from './report-workflow.service';

@Controller('administration')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ReportWorkflowController {
  constructor(private readonly service: ReportWorkflowService) {}

  @Post('report-requests')
  createReportRequest(
    @Body() dto: CreateInstitutionalReportRequestDto,
    @Req() req: any,
  ) {
    return this.service.createReportRequest(dto, this.actor(req));
  }

  @Get('report-requests')
  listReportRequests(@Req() req: any) {
    return this.service.listReportRequests(this.actor(req));
  }

  @Get('report-requests/:requestId')
  getReportRequest(@Param('requestId') requestId: string, @Req() req: any) {
    return this.service.getReportRequest(requestId, this.actor(req));
  }

  @Post('report-requests/:requestId/targets/generate')
  generateTargets(
    @Param('requestId') requestId: string,
    @Body() dto: GenerateReportRequestTargetsDto,
    @Req() req: any,
  ) {
    return this.service.generateTargets(requestId, dto, this.actor(req));
  }

  @Get('report-requests/:requestId/targets')
  listRequestTargets(@Param('requestId') requestId: string, @Req() req: any) {
    return this.service.listRequestTargets(requestId, this.actor(req));
  }

  @Post('report-requests/:requestId/targets/:targetId/review')
  reviewTarget(
    @Param('requestId') requestId: string,
    @Param('targetId') targetId: string,
    @Body() dto: ReviewReportTargetDto,
    @Req() req: any,
  ) {
    return this.service.reviewTarget(requestId, targetId, dto, this.actor(req));
  }

  @Get('schools/:schoolId/report-targets')
  listSchoolReportTargets(
    @Param('schoolId') schoolId: string,
    @Req() req: any,
  ) {
    return this.service.listSchoolReportTargets(schoolId, this.actor(req));
  }

  @Get('schools/:schoolId/report-targets/:targetId')
  getSchoolReportTarget(
    @Param('schoolId') schoolId: string,
    @Param('targetId') targetId: string,
    @Req() req: any,
  ) {
    return this.service.getSchoolReportTarget(schoolId, targetId, this.actor(req));
  }

  @Put('schools/:schoolId/report-targets/:targetId/draft')
  saveDraft(
    @Param('schoolId') schoolId: string,
    @Param('targetId') targetId: string,
    @Body() dto: SaveReportDraftDto,
    @Req() req: any,
  ) {
    return this.service.saveDraft(schoolId, targetId, dto, this.actor(req));
  }

  @Post('schools/:schoolId/report-targets/:targetId/submit')
  submitTarget(
    @Param('schoolId') schoolId: string,
    @Param('targetId') targetId: string,
    @Body() dto: SubmitReportTargetDto,
    @Req() req: any,
  ) {
    return this.service.submitTarget(schoolId, targetId, dto, this.actor(req));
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
