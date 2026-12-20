import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  AcademicTransitionService,
  TransitionActor,
  TransitionOptions,
} from './academic-transition.service';

const ADMIN_ROLES = [
  'Director',
  'Deputy Director',
  'Head Teacher',
  'Deputy Head Teacher',
  'Deputy Head',
  'Deputy',
  'HOD',
  'HeadTeacher',
  'DeputyHeadTeacher',
];
const READ_ROLES = [...ADMIN_ROLES, 'Teacher', 'Class Teacher', 'ClassTeacher'];

function actorFrom(req: any): TransitionActor {
  return { id: req.user?.id, email: req.user?.email };
}

@Controller('academic-transition')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AcademicTransitionController {
  constructor(private readonly service: AcademicTransitionService) {}

  @Post('preview')
  @Roles(...READ_ROLES)
  preview(
    @Body()
    body: {
      fromAcademicYearId: string;
      toAcademicYearId: string;
      options?: TransitionOptions;
    } & TransitionOptions,
    @Req() req: any,
  ) {
    return this.service.previewTransition(
      body.fromAcademicYearId,
      body.toAcademicYearId,
      req.user.schoolId,
      body.options ?? body,
      actorFrom(req),
    );
  }

  @Post('manual/preview')
  @Roles(...ADMIN_ROLES)
  manualPreview(@Body() body: any, @Req() req: any) {
    return this.service.manualPreview(body, req.user.schoolId, actorFrom(req));
  }

  @Post('manual/:batchId/execute')
  @Roles(...ADMIN_ROLES)
  manualExecute(@Param('batchId') batchId: string, @Req() req: any) {
    return this.service.manualExecute(batchId, req.user.schoolId, actorFrom(req));
  }

  @Post(':batchId/execute')
  @Roles(...ADMIN_ROLES)
  execute(@Param('batchId') batchId: string, @Body() body: { wait?: boolean }, @Req() req: any) {
    return this.service.executeTransition(
      batchId,
      req.user.schoolId,
      actorFrom(req),
      body?.wait === true,
    );
  }

  @Post(':batchId/retry')
  @Roles(...ADMIN_ROLES)
  retry(@Param('batchId') batchId: string, @Body() body: { wait?: boolean }, @Req() req: any) {
    return this.service.retryTransition(
      batchId,
      req.user.schoolId,
      actorFrom(req),
      body?.wait === true,
    );
  }

  @Post(':batchId/cancel')
  @Roles(...ADMIN_ROLES)
  cancel(@Param('batchId') batchId: string, @Req() req: any) {
    return this.service.cancelBatch(batchId, req.user.schoolId);
  }

  @Get('batches')
  @Roles(...READ_ROLES)
  listBatches(
    @Req() req: any,
    @Query('fromAcademicYearId') fromAcademicYearId?: string,
    @Query('toAcademicYearId') toAcademicYearId?: string,
  ) {
    return this.service.listBatches(req.user.schoolId, {
      fromAcademicYearId,
      toAcademicYearId,
    });
  }

  @Get('batches/:batchId/report')
  @Roles(...READ_ROLES)
  getReport(@Param('batchId') batchId: string, @Req() req: any) {
    return this.service.getBatchReport(batchId, req.user.schoolId);
  }

  @Get('batches/:batchId')
  @Roles(...READ_ROLES)
  getBatch(@Param('batchId') batchId: string, @Req() req: any) {
    return this.service.getBatch(batchId, req.user.schoolId);
  }

  @Get('students/:studentId/history')
  @Roles(...READ_ROLES)
  getStudentHistory(@Param('studentId') studentId: string, @Req() req: any) {
    return this.service.getStudentPromotionHistory(studentId, req.user.schoolId);
  }

  @Patch('students/:studentId/flags')
  @Roles(...ADMIN_ROLES)
  updateStudentFlags(
    @Param('studentId') studentId: string,
    @Body() body: { promotionRequiresReview?: boolean; repeatRequested?: boolean },
    @Req() req: any,
  ) {
    return this.service.updateStudentPromotionFlags(studentId, req.user.schoolId, body ?? {});
  }

  @Get('graduated')
  @Roles(...READ_ROLES)
  getGraduated(@Req() req: any, @Query('academicYearId') academicYearId?: string) {
    return this.service.getGraduatedStudents(req.user.schoolId, academicYearId);
  }

  @Get('class-progression')
  @Roles(...READ_ROLES)
  getClassProgression(@Req() req: any) {
    return this.service.getClassProgression(req.user.schoolId);
  }

  @Patch('class-progression')
  @Roles(...ADMIN_ROLES)
  updateClassProgression(
    @Body()
    body: {
      items: Array<{
        classId: string;
        nextClassId?: string | null;
        isFinalClass?: boolean;
        progressionGroup?: string | null;
      }>;
    },
    @Req() req: any,
  ) {
    return this.service.updateClassProgression(
      req.user.schoolId,
      body?.items,
      actorFrom(req),
    );
  }
}
