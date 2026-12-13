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
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { DataExchangeService } from './data-exchange.service';
import {
  CreateDataCatalogueEntryDto,
  CreateDataMappingDto,
  GenerateDataSnapshotDto,
  ReviewDataSnapshotDto,
} from './dto/data-exchange.dto';

@Controller('administration/data-exchange')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DataExchangeController {
  constructor(private readonly service: DataExchangeService) {}

  @Get('catalogue')
  listCatalogue() {
    return this.service.listCatalogue();
  }

  @Get('catalogue/:code')
  getCatalogueEntry(@Param('code') code: string) {
    return this.service.getCatalogueEntry(code);
  }

  @Post('catalogue')
  @Roles('SuperAdmin')
  createCatalogueEntry(@Body() dto: CreateDataCatalogueEntryDto, @Req() req: any) {
    return this.service.createCatalogueEntry(dto, this.actor(req));
  }

  @Post('catalogue/:code/mappings')
  @Roles('SuperAdmin')
  createMapping(
    @Param('code') code: string,
    @Body() dto: CreateDataMappingDto,
    @Req() req: any,
  ) {
    return this.service.createMapping(code, dto, this.actor(req));
  }

  @Post('schools/:schoolId/snapshots')
  generateSnapshot(
    @Param('schoolId') schoolId: string,
    @Body() dto: GenerateDataSnapshotDto,
    @Req() req: any,
  ) {
    return this.service.generateSchoolSnapshot(schoolId, dto, this.actor(req));
  }

  @Get('schools/:schoolId/snapshots')
  listSchoolSnapshots(
    @Param('schoolId') schoolId: string,
    @Query('category') category: string | undefined,
    @Query('termId') termId: string | undefined,
    @Query('page') page: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: any,
  ) {
    return this.service.listSchoolSnapshots(
      schoolId,
      { category, termId, page, limit },
      this.actor(req),
    );
  }

  @Get('snapshots/:snapshotId')
  getSnapshot(@Param('snapshotId') snapshotId: string, @Req() req: any) {
    return this.service.getSnapshot(snapshotId, this.actor(req));
  }

  @Patch('snapshots/:snapshotId/review')
  @Roles('SuperAdmin')
  reviewSnapshot(
    @Param('snapshotId') snapshotId: string,
    @Body() dto: ReviewDataSnapshotDto,
    @Req() req: any,
  ) {
    return this.service.reviewSnapshot(snapshotId, dto, this.actor(req));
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
