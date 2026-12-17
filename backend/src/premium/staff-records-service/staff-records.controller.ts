import {
  Controller, Get, Post, Put, Delete, Body, Param, Query, Req, Res,
  UseGuards, Logger, Header,
  UseInterceptors, UploadedFile, BadRequestException,
} from '@nestjs/common';
import { Response } from 'express';
import { StaffRecordsService } from './staff-records.service';
import { StaffTemplateService } from './staff-template.service';
import { StaffExcelService } from './staff-excel.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { FileInterceptor } from '@nestjs/platform-express';

export const ADMIN_ROLES = ['Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'SuperAdmin'];
export const STAFF_SELF_ROLES = [
  'Teacher', 'Class Teacher', 'Primary Teacher', 'Subject Teacher', 'HOD', 'Head of Department', 'Director',
  'Head Teacher', 'Deputy Head', 'Deputy Head Teacher', 'Deputy', 'Deputy Director',
  'Lower Primary Senior Teacher', 'Upper Primary Senior Teacher', 'Senior Teacher',
  'Lecturer', 'Research Supervisor',
  'Accountant', 'Secretary', 'Non-Teaching Staff', 'Non Teaching Staff', 'NON_TEACHING',
];

@Controller('premium/staff-records')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StaffRecordsController {
  private readonly logger = new Logger(StaffRecordsController.name);

  constructor(
    private readonly staffRecordsService: StaffRecordsService,
    private readonly staffTemplateService: StaffTemplateService,
    private readonly staffExcelService: StaffExcelService,
  ) {}

  private selfProfileRoles(req: any): string[] {
    return [...(req.user?.roles || []), ...(req.user?.schoolRoles || [])];
  }

  // ══════════════════════════════════════════
  // HR PROFILES
  // ══════════════════════════════════════════

  @Get('my-advanced-profile')
  @Roles(...STAFF_SELF_ROLES)
  getMyAdvancedProfile(@Req() req: any) {
    return this.staffRecordsService.getMyAdvancedProfile(
      req.user?.sub || req.user?.id,
      req.user.schoolId,
      this.selfProfileRoles(req),
    );
  }

  @Put('my-advanced-profile')
  @Roles(...STAFF_SELF_ROLES)
  updateMyAdvancedProfile(@Req() req: any, @Body() body: any) {
    return this.staffRecordsService.updateMyAdvancedProfile(
      req.user?.sub || req.user?.id,
      req.user.schoolId,
      body,
      this.selfProfileRoles(req),
    );
  }

  @Get('my-advanced-profile/lookups')
  @Roles(...STAFF_SELF_ROLES)
  getMyAdvancedProfileLookups(@Req() req: any) {
    return this.staffTemplateService.getInstitutionalLookups(req.user.schoolId);
  }

  @Get('profiles')
  @Roles(...ADMIN_ROLES)
  findAllProfiles(@Req() req: any) {
    return this.staffRecordsService.findAllProfiles(req.user?.schoolId || req.query.schoolId);
  }

  @Get('profiles/search/query')
  @Roles(...ADMIN_ROLES)
  searchProfiles(@Req() req: any, @Query('q') q: string) {
    return this.staffRecordsService.searchProfiles(req.user.schoolId, q);
  }

  @Get('profiles/:id')
  @Roles(...ADMIN_ROLES)
  findProfileById(@Param('id') id: string) {
    return this.staffRecordsService.findProfileById(id);
  }

  @Get('profiles/staff/:staffId')
  @Roles(...ADMIN_ROLES)
  findProfileByStaffId(@Param('staffId') staffId: string) {
    return this.staffRecordsService.findProfileByStaffId(staffId);
  }

  @Post('profiles')
  @Roles(...ADMIN_ROLES)
  createProfile(@Body() body: any, @Req() req: any) {
    return this.staffRecordsService.createProfile(body, req.user.schoolId);
  }

  @Put('profiles/:id')
  @Roles(...ADMIN_ROLES)
  updateProfile(@Param('id') id: string, @Body() body: any) {
    this.logger.log(`updateProfile start - id=${id}`);
    return this.staffRecordsService.updateProfile(id, body);
  }

  @Delete('profiles/:id')
  @Roles(...ADMIN_ROLES)
  deleteProfile(@Param('id') id: string) {
    return this.staffRecordsService.deleteProfile(id);
  }

  // ══════════════════════════════════════════
  // EMPLOYMENT RECORDS
  // ══════════════════════════════════════════

  @Get('profiles/:profileId/employment')
  @Roles(...ADMIN_ROLES)
  findEmploymentRecords(@Param('profileId') profileId: string) {
    return this.staffRecordsService.findEmploymentRecords(profileId);
  }

  @Post('profiles/:profileId/employment')
  @Roles(...ADMIN_ROLES)
  addEmploymentRecord(@Param('profileId') profileId: string, @Body() body: any) {
    return this.staffRecordsService.addEmploymentRecord(profileId, body);
  }

  @Delete('employment/:id')
  @Roles(...ADMIN_ROLES)
  deleteEmploymentRecord(@Param('id') id: string) {
    return this.staffRecordsService.deleteEmploymentRecord(id);
  }

  // ══════════════════════════════════════════
  // POSITIONS
  // ══════════════════════════════════════════

  @Get('profiles/:profileId/positions')
  @Roles(...ADMIN_ROLES)
  findPositions(@Param('profileId') profileId: string) {
    return this.staffRecordsService.findPositions(profileId);
  }

  @Post('profiles/:profileId/positions')
  @Roles(...ADMIN_ROLES)
  addPosition(@Param('profileId') profileId: string, @Body() body: any) {
    return this.staffRecordsService.addPosition(profileId, body);
  }

  // ══════════════════════════════════════════
  // ALLOWANCES
  // ══════════════════════════════════════════

  @Get('profiles/:profileId/allowances')
  @Roles(...ADMIN_ROLES)
  findAllowances(@Param('profileId') profileId: string) {
    return this.staffRecordsService.findAllowances(profileId);
  }

  @Post('profiles/:profileId/allowances')
  @Roles(...ADMIN_ROLES)
  addAllowance(@Param('profileId') profileId: string, @Body() body: any) {
    return this.staffRecordsService.addAllowance(profileId, body);
  }

  @Post('allowances/:id/toggle')
  @Roles(...ADMIN_ROLES)
  toggleAllowance(@Param('id') id: string) {
    return this.staffRecordsService.toggleAllowance(id);
  }

  // ══════════════════════════════════════════
  // CONTRACTS
  // ══════════════════════════════════════════

  @Get('profiles/:profileId/contracts')
  @Roles(...ADMIN_ROLES)
  findContracts(@Param('profileId') profileId: string) {
    return this.staffRecordsService.findContracts(profileId);
  }

  @Post('profiles/:profileId/contracts')
  @Roles(...ADMIN_ROLES)
  addContract(@Param('profileId') profileId: string, @Body() body: any) {
    return this.staffRecordsService.addContract(profileId, body);
  }

  // ══════════════════════════════════════════
  // SYNC
  // ══════════════════════════════════════════

  @Post('sync/:id')
  @Roles(...ADMIN_ROLES)
  syncProfile(@Param('id') id: string) {
    return this.staffRecordsService.syncProfile(id);
  }

  @Post('sync-all')
  @Roles(...ADMIN_ROLES)
  syncAll(@Req() req: any) {
    return this.staffRecordsService.syncAll(req.user.schoolId);
  }

  @Get('sync/status')
  @Roles(...ADMIN_ROLES)
  getSyncStatus(@Req() req: any) {
    return this.staffRecordsService.getSyncStatus(req.user.schoolId);
  }

  @Get('sync/history')
  @Roles(...ADMIN_ROLES)
  getSyncHistory(@Req() req: any) {
    return this.staffRecordsService.getSyncHistory(req.user.schoolId);
  }

  // ══════════════════════════════════════════
  // TEMPLATES (DYNAMIC COLUMN ENGINE)
  // ══════════════════════════════════════════

  @Get('templates')
  @Roles(...ADMIN_ROLES)
  findAllTemplates(@Req() req: any) {
    return this.staffTemplateService.findAllTemplates(req.user.schoolId);
  }

  @Get('institutional-returns')
  @Roles(...ADMIN_ROLES)
  getInstitutionalReturns(@Req() req: any) {
    return this.staffTemplateService.getInstitutionalReturns(req.user.schoolId);
  }

  @Get('canonical-fields')
  @Roles(...ADMIN_ROLES)
  getCanonicalFields() {
    return this.staffTemplateService.getCanonicalFields();
  }

  @Post('templates/upload')
  @Roles(...ADMIN_ROLES)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024 } }))
  uploadTemplate(@UploadedFile() file: Express.Multer.File, @Body() body: any, @Req() req: any) {
    if (!file) throw new BadRequestException('No Excel workbook provided');
    return this.staffTemplateService.uploadTemplate(req.user.schoolId, file, body);
  }

  @Get('lookups')
  @Roles(...ADMIN_ROLES)
  getInstitutionalLookups(@Req() req: any, @Query('category') category?: string) {
    return this.staffTemplateService.getInstitutionalLookups(req.user.schoolId, category);
  }

  @Post('lookups')
  @Roles(...ADMIN_ROLES)
  addInstitutionalLookup(@Req() req: any, @Body() body: { category: string; label: string; parentCode?: string }) {
    return this.staffTemplateService.addInstitutionalLookup(req.user.schoolId, body);
  }

  @Post('institutional-returns/quick-compile')
  @Roles(...ADMIN_ROLES)
  quickCompile(@Body() body: { templateId: string; period: string }, @Req() req: any) {
    return this.staffTemplateService.quickCompile({ ...body, schoolId: req.user.schoolId, performedBy: req.user?.sub || req.user?.id });
  }

  @Get('templates/:id')
  @Roles(...ADMIN_ROLES)
  findTemplateById(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.findTemplateById(id, req.user.schoolId);
  }

  @Post('templates')
  @Roles(...ADMIN_ROLES)
  createTemplate(@Body() body: any, @Req() req: any) {
    return this.staffTemplateService.createTemplate({ ...body, schoolId: req.user.schoolId });
  }

  @Put('templates/:id')
  @Roles(...ADMIN_ROLES)
  updateTemplate(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.staffTemplateService.updateTemplate(id, req.user.schoolId, body);
  }

  @Delete('templates/:id')
  @Roles(...ADMIN_ROLES)
  deleteTemplate(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.deleteTemplate(id, req.user.schoolId);
  }

  @Post('templates/:id/duplicate')
  @Roles(...ADMIN_ROLES)
  duplicateTemplate(@Param('id') id: string, @Body('name') name: string, @Req() req: any) {
    return this.staffTemplateService.duplicateTemplate(id, req.user.schoolId, name);
  }

  // ── Template Columns ──

  @Post('templates/:templateId/columns')
  @Roles(...ADMIN_ROLES)
  addColumn(@Param('templateId') templateId: string, @Body() body: any, @Req() req: any) {
    return this.staffTemplateService.addColumn(templateId, req.user.schoolId, body);
  }

  @Post('templates/:templateId/columns/insert')
  @Roles(...ADMIN_ROLES)
  insertColumn(@Param('templateId') templateId: string, @Body() body: any, @Req() req: any) {
    return this.staffTemplateService.insertColumn(templateId, req.user.schoolId, body);
  }

  @Put('columns/:id')
  @Roles(...ADMIN_ROLES)
  updateColumn(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.staffTemplateService.updateColumn(id, req.user.schoolId, body);
  }

  @Delete('columns/:id')
  @Roles(...ADMIN_ROLES)
  deleteColumn(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.deleteColumn(id, req.user.schoolId);
  }

  @Post('templates/:templateId/columns/reorder')
  @Roles(...ADMIN_ROLES)
  reorderColumns(@Param('templateId') templateId: string, @Body() body: { columns: { id: string; order: number }[] }, @Req() req: any) {
    return this.staffTemplateService.reorderColumns(templateId, req.user.schoolId, body.columns);
  }

  // ══════════════════════════════════════════
  // SUBMISSIONS (STAFF RETURNS)
  // ══════════════════════════════════════════

  @Get('submissions')
  @Roles(...ADMIN_ROLES)
  findAllSubmissions(@Req() req: any, @Query('templateId') templateId?: string) {
    return this.staffTemplateService.findAllSubmissions(req.user.schoolId, templateId);
  }

  @Get('submissions/:id')
  @Roles(...ADMIN_ROLES)
  findSubmissionById(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.findSubmissionById(id, req.user.schoolId);
  }

  @Post('submissions')
  @Roles(...ADMIN_ROLES)
  createSubmission(@Body() body: any, @Req() req: any) {
    return this.staffTemplateService.createSubmission({ ...body, schoolId: req.user.schoolId });
  }

  @Put('submissions/:id/data')
  @Roles(...ADMIN_ROLES)
  updateSubmissionData(@Param('id') id: string, @Body('data') data: any[], @Req() req: any) {
    return this.staffTemplateService.updateSubmission(id, req.user.schoolId, data);
  }

  @Put('submissions/:id/staff/:staffId/field')
  @Roles(...ADMIN_ROLES)
  updateSubmissionStaffField(@Param('id') id: string, @Param('staffId') staffId: string, @Body() body: { key: string; value: any }, @Req() req: any) {
    return this.staffTemplateService.updateSubmissionStaffField(id, req.user.schoolId, staffId, body.key, body.value, req.user?.sub || req.user?.id);
  }

  @Put('submissions/:id/staff/:staffId/fields')
  @Roles(...ADMIN_ROLES)
  updateSubmissionStaffFields(@Param('id') id: string, @Param('staffId') staffId: string, @Body('fields') fields: Record<string, any>, @Req() req: any) {
    return this.staffTemplateService.updateSubmissionStaffFields(id, req.user.schoolId, staffId, fields, req.user?.sub || req.user?.id);
  }

  @Post('submissions/:id/submit')
  @Roles(...ADMIN_ROLES)
  submitSubmission(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.submitSubmission(id, req.user.schoolId, req.user?.sub || req.user?.id);
  }

  @Post('submissions/:id/reopen')
  @Roles(...ADMIN_ROLES)
  reopenSubmission(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.reopenSubmission(id, req.user.schoolId, req.user?.sub || req.user?.id);
  }

  @Post('submissions/:id/approve')
  @Roles('Director', 'SuperAdmin')
  approveSubmission(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.approveSubmission(id, req.user.schoolId, req.user?.sub || req.user?.id);
  }

  @Delete('submissions/:id')
  @Roles(...ADMIN_ROLES)
  deleteSubmission(@Param('id') id: string, @Req() req: any) {
    return this.staffTemplateService.deleteSubmission(id, req.user.schoolId);
  }

  // ══════════════════════════════════════════
  // EXCEL EXPORTS
  // ══════════════════════════════════════════

  @Get('exports/submission/:id')
  @Roles(...ADMIN_ROLES)
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async exportSubmissionExcel(@Param('id') id: string, @Req() req: any, @Res() res: Response) {
    const school = await this.staffRecordsService.getSchoolInfo(req.user.schoolId);
    const buffer = await this.staffExcelService.generateInstitutionalReturnExcel(id, req.user.schoolId, {
      schoolName: school?.name,
      address: school?.address,
      province: school?.province,
      district: school?.district,
      constituency: school?.constituency,
      ward: school?.ward,
      zone: school?.zone,
      schoolType: school?.schoolType,
      emisNumber: school?.emisNumber,
      registrationNumber: school?.registrationNumber,
      phone: school?.phone,
      email: school?.email,
      website: school?.website,
      motto: school?.motto,
      academicYear: req.query.academicYear,
      term: req.query.term,
      generatedBy: req.user?.sub || req.user?.id,
    });
    res.setHeader('Content-Disposition', `attachment; filename="staff-return-${id.slice(0, 8)}.xlsx"`);
    res.send(buffer);
  }

  @Get('exports/template/:id')
  @Roles(...ADMIN_ROLES)
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async exportTemplateExcel(@Param('id') id: string, @Req() req: any, @Res() res: Response) {
    const school = await this.staffRecordsService.getSchoolInfo(req.user.schoolId);
    const buffer = await this.staffExcelService.generateTemplateExcel(id, req.user.schoolId, {
      schoolName: school?.name,
      address: school?.address,
      province: school?.province,
      district: school?.district,
      constituency: school?.constituency,
      ward: school?.ward,
      zone: school?.zone,
      schoolType: school?.schoolType,
      emisNumber: school?.emisNumber,
      registrationNumber: school?.registrationNumber,
      phone: school?.phone,
      email: school?.email,
      website: school?.website,
       motto: school?.motto,
       period: req.query.period,
       academicYear: req.query.academicYear,
       term: req.query.term,
     });
    res.setHeader('Content-Disposition', `attachment; filename="template-${id.slice(0, 8)}.xlsx"`);
    res.send(buffer);
  }

  @Get('exports/profiles')
  @Roles(...ADMIN_ROLES)
  @Header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async exportProfilesExcel(@Req() req: any, @Res() res: Response) {
    const school = await this.staffRecordsService.getSchoolInfo(req.user.schoolId);
    const buffer = await this.staffExcelService.generateStaffProfileExport(req.user.schoolId, {
      schoolName: school?.name,
      address: school?.address,
      province: school?.province,
      district: school?.district,
      constituency: school?.constituency,
      ward: school?.ward,
      zone: school?.zone,
      schoolType: school?.schoolType,
      emisNumber: school?.emisNumber,
      registrationNumber: school?.registrationNumber,
      phone: school?.phone,
      email: school?.email,
      website: school?.website,
      motto: school?.motto,
    });
    res.setHeader('Content-Disposition', `attachment; filename="staff-profiles.xlsx"`);
    res.send(buffer);
  }

  // ══════════════════════════════════════════
  // TRANSFERS
  // ══════════════════════════════════════════

  @Get('transfers')
  @Roles(...ADMIN_ROLES)
  findAllTransfers(@Req() req: any) {
    return this.staffRecordsService.findAllTransfers(req.user.schoolId);
  }

  @Get('transfers/:id')
  @Roles(...ADMIN_ROLES)
  findTransferById(@Param('id') id: string) {
    return this.staffRecordsService.findTransferById(id);
  }

  @Post('transfers')
  @Roles(...ADMIN_ROLES)
  createTransfer(@Body() body: any) {
    return this.staffRecordsService.createTransfer(body);
  }

  @Post('transfers/:id/approve')
  @Roles('Director', 'SuperAdmin')
  approveTransfer(@Param('id') id: string, @Req() req: any) {
    return this.staffRecordsService.approveTransfer(id, req.user?.sub || req.user?.id);
  }

  @Post('transfers/:id/complete')
  @Roles(...ADMIN_ROLES)
  completeTransfer(@Param('id') id: string) {
    return this.staffRecordsService.completeTransfer(id);
  }

  @Delete('transfers/:id')
  @Roles('SuperAdmin')
  deleteTransfer(@Param('id') id: string) {
    return this.staffRecordsService.deleteTransfer(id);
  }

  // ══════════════════════════════════════════
  // QUALIFICATIONS
  // ══════════════════════════════════════════

  @Get('qualifications/:profileId')
  @Roles(...ADMIN_ROLES)
  findQualificationsByProfile(@Param('profileId') profileId: string) {
    return this.staffRecordsService.findQualificationsByProfile(profileId);
  }

  @Post('qualifications')
  @Roles(...ADMIN_ROLES)
  addQualification(@Body() body: any) {
    return this.staffRecordsService.addQualification(body);
  }

  @Post('qualifications/:id/verify')
  @Roles('Director', 'SuperAdmin')
  verifyQualification(@Param('id') id: string, @Req() req: any) {
    return this.staffRecordsService.verifyQualification(id, req.user?.sub || req.user?.id);
  }

  @Delete('qualifications/:id')
  @Roles('Director', 'SuperAdmin')
  deleteQualification(@Param('id') id: string) {
    return this.staffRecordsService.deleteQualification(id);
  }

  // ══════════════════════════════════════════
  // AUDIT LOGS
  // ══════════════════════════════════════════

  @Get('audit-logs')
  @Roles(...ADMIN_ROLES)
  getAuditLogs(@Req() req: any) {
    return this.staffTemplateService.getAuditLogs(req.user.schoolId);
  }

  // ══════════════════════════════════════════
  // ANALYTICS
  // ══════════════════════════════════════════

  @Get('analytics')
  @Roles(...ADMIN_ROLES)
  getStaffAnalytics(@Req() req: any) {
    return this.staffRecordsService.getStaffAnalytics(req.user.schoolId);
  }

  @Get('analytics/district/:district')
  @Roles('Director', 'SuperAdmin')
  getDistrictStaffSummary(@Param('district') district: string) {
    return this.staffRecordsService.getDistrictStaffSummary(district);
  }
}
