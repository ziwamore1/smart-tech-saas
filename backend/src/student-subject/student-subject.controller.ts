import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { StudentSubjectService } from './student-subject.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

const EDIT_ROLES = ['Teacher', 'Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD', 'Class Teacher'];
const ADMIN_ROLES = ['Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD'];

function actorFrom(req: any) {
  return { id: req.user?.id, email: req.user?.email, roles: req.user?.roles };
}

function isDirector(req: any) {
  if (req.user?.isSuperAdmin === true) return true;
  return (req.user?.roles || []).some((role: string) => {
    const normalized = String(role).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return normalized === 'DIRECTOR' || normalized === 'DEPUTYDIRECTOR' || normalized === 'HEADTEACHER';
  });
}

function canManageSpecialSubjects(req: any) {
  if (isDirector(req)) return true;
  return (req.user?.roles || []).some((role: string) =>
    String(role).toUpperCase().replace(/[^A-Z0-9]/g, '') === 'HOD',
  );
}

@Controller('student-subjects')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StudentSubjectController {
  constructor(private readonly service: StudentSubjectService) {}

  @Get('student/:studentId')
  getStudentSubjects(@Param('studentId') studentId: string, @Query('schoolId') schoolId: string, @Req() req: any) {
    const resolvedSchool = schoolId || req.user?.schoolId;
    if (resolvedSchool && req.user?.schoolId && resolvedSchool !== req.user.schoolId) {
      throw new ForbiddenException('Cross-school access denied');
    }
    return this.service.getStudentSubjects(studentId, req.user?.schoolId || resolvedSchool);
  }

  @Get('class/:classId')
  getClassAssignments(
    @Param('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Req() req: any,
  ) {
    return this.service.getClassSubjectAssignments(classId, academicYearId, req.user?.schoolId);
  }

  @Get('class/:classId/missing')
  getStudentsWithoutSubjects(
    @Param('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Req() req: any,
  ) {
    return this.service.getStudentsWithoutSubjects(classId, req.user?.schoolId, academicYearId);
  }

  @Get('config/:classId')
  getClassSubjectConfig(
    @Param('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Req() req: any,
  ) {
    return this.service.getClassSubjectConfig(classId, req.user.schoolId, academicYearId);
  }

  @Get('overview/:classId')
  getOverview(
    @Param('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('search') search: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: any,
  ) {
    return this.service.getClassAssignmentOverview(classId, req.user.schoolId, {
      academicYearId,
      search,
      statusFilter: status,
    });
  }

  @Get('detail/:studentId')
  getStudentDetail(
    @Param('studentId') studentId: string,
    @Query('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Req() req: any,
  ) {
    if (!classId) throw new BadRequestException('classId is required');
    return this.service.getStudentAssignmentDetail(studentId, classId, req.user.schoolId, academicYearId);
  }

  @Get('history/:studentId')
  getStudentHistory(
    @Param('studentId') studentId: string,
    @Query('classId') classId: string | undefined,
    @Req() req: any,
  ) {
    return this.service.getStudentAssignmentHistory(studentId, req.user.schoolId, classId);
  }

  @Post('assign')
  @Roles(...EDIT_ROLES)
  assign(
    @Body() body: { studentId: string; subjectIds: string[]; classId: string; academicYearId?: string },
    @Req() req: any,
  ) {
    return this.service.assignSubjects(
      body.studentId,
      body.subjectIds,
      body.classId,
      req.user.schoolId,
      body.academicYearId,
      actorFrom(req),
    );
  }

  @Post('bulk-assign')
  @Roles(...EDIT_ROLES)
  bulkAssign(
    @Body() body: { classId: string; assignments: Array<{ studentId: string; subjectIds: string[] }>; academicYearId?: string },
    @Req() req: any,
  ) {
    return this.service.bulkAssign(body.classId, body.assignments, req.user.schoolId, body.academicYearId, actorFrom(req));
  }

  @Post('bulk-operation')
  @Roles(...EDIT_ROLES)
  bulkOperation(
    @Body()
    body: {
      classId: string;
      operation:
        | 'SET_OPTIONAL'
        | 'ADD_OPTIONAL'
        | 'REMOVE_OPTIONAL'
        | 'CLEAR_OPTIONAL'
        | 'COPY_FROM_STUDENT'
        | 'RECONCILE_COMPULSORY';
      studentIds?: string[];
      subjectIds?: string[];
      sourceStudentId?: string;
      academicYearId?: string;
      reason?: string;
      dryRun?: boolean;
    },
    @Req() req: any,
  ) {
    if (!body?.classId) throw new BadRequestException('classId is required');
    return this.service.bulkOperation(
      body.classId,
      req.user.schoolId,
      {
        operation: body.operation,
        studentIds: body.studentIds,
        subjectIds: body.subjectIds,
        sourceStudentId: body.sourceStudentId,
        academicYearId: body.academicYearId,
        reason: body.reason,
        dryRun: body.dryRun,
      },
      actorFrom(req),
    );
  }

  @Patch('detail/:studentId')
  @Roles(...EDIT_ROLES)
  editStudentAssignment(
    @Param('studentId') studentId: string,
    @Body()
    body: {
      classId: string;
      optionalSubjectIds: string[];
      specialOptionalSubjectIds?: string[];
      academicYearId?: string;
      reason?: string;
      overrideCompulsoryRemoval?: boolean;
      removeCompulsorySubjectId?: string;
    },
    @Req() req: any,
  ) {
    if (!body?.classId) throw new BadRequestException('classId is required');
    if (body.removeCompulsorySubjectId) {
      if (!isDirector(req)) {
        throw new ForbiddenException('Only an authorised administrator can override a compulsory subject');
      }
      if (!body.reason?.trim()) {
        throw new BadRequestException('A reason is required for a compulsory subject override');
      }
    }
    if (body.specialOptionalSubjectIds !== undefined && !canManageSpecialSubjects(req)) {
      throw new ForbiddenException('Only a Director or HOD can assign special optional subjects');
    }
    return this.service.editStudentAssignment(
      studentId,
      body.classId,
      req.user.schoolId,
      {
        optionalSubjectIds: body.optionalSubjectIds,
        specialOptionalSubjectIds: body.specialOptionalSubjectIds,
        academicYearId: body.academicYearId,
        reason: body.reason,
        overrideCompulsoryRemoval: body.overrideCompulsoryRemoval === true || isDirector(req),
        removeCompulsorySubjectId: body.removeCompulsorySubjectId,
      },
      actorFrom(req),
    );
  }

  @Delete()
  @Roles(...EDIT_ROLES)
  unassign(
    @Query('studentId') studentId: string,
    @Query('subjectId') subjectId: string,
    @Query('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('reason') reason: string | undefined,
    @Query('override') override: string | undefined,
    @Req() req: any,
  ) {
    const wantsOverride = override === 'true';
    if (wantsOverride && !isDirector(req)) {
      throw new ForbiddenException('Only an authorised administrator can override a compulsory subject');
    }
    return this.service.unassignSubject(studentId, subjectId, classId, req.user.schoolId, {
      override: wantsOverride && isDirector(req),
      reason,
      actor: actorFrom(req),
      academicYearId,
    });
  }

  @Get('diagnostics/:classId')
  @Roles(...ADMIN_ROLES)
  diagnose(
    @Param('classId') classId: string,
    @Query('academicYearId') academicYearId: string | undefined,
    @Req() req: any,
  ) {
    return this.service.diagnoseClassAssignments(classId, req.user.schoolId, academicYearId);
  }

  @Post('reconcile/:classId')
  @Roles(...ADMIN_ROLES)
  reconcile(
    @Param('classId') classId: string,
    @Body()
    body: {
      academicYearId?: string;
      addMissingCompulsory?: boolean;
      resolveDuplicates?: boolean;
      removeNotOffered?: boolean;
      studentIds?: string[];
      dryRun?: boolean;
      reason?: string;
    },
    @Req() req: any,
  ) {
    return this.service.reconcileClass(
      classId,
      req.user.schoolId,
      {
        academicYearId: body?.academicYearId,
        addMissingCompulsory: body?.addMissingCompulsory,
        resolveDuplicates: body?.resolveDuplicates,
        removeNotOffered: body?.removeNotOffered === true,
        studentIds: body?.studentIds,
        dryRun: body?.dryRun,
        reason: body?.reason,
      },
      actorFrom(req),
    );
  }
}
