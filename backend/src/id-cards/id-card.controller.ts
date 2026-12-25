import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { IdCardService } from './id-card.service';

@Controller('id-card-templates')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD')
export class IdCardTemplateController {
  constructor(private readonly service: IdCardService) {}
  @Get() list(@Req() req: { user: { schoolId: string } }) { return this.service.list(req.user.schoolId); }
  @Get(':id') get(@Param('id') id: string, @Req() req: { user: { schoolId: string } }) { return this.service.get(id, req.user.schoolId); }
  @Post() create(@Body() body: { name: string; description?: string; orientation?: 'PORTRAIT' | 'LANDSCAPE'; widthMm?: number; heightMm?: number; designJson: unknown; thumbnailUrl?: string }, @Req() req: { user: { schoolId: string; id: string; roles: string[] } }) { this.service.assertAdmin(req.user.roles); return this.service.create(body, req.user.schoolId, req.user.id); }
  @Put(':id') @Patch(':id') update(@Param('id') id: string, @Body() body: { name?: string; description?: string; status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED'; isDefault?: boolean; designJson?: unknown; thumbnailUrl?: string }, @Req() req: { user: { schoolId: string; id: string; roles: string[] } }) { this.service.assertAdmin(req.user.roles); return this.service.update(id, body, req.user.schoolId, req.user.id); }
  @Delete(':id') remove(@Param('id') id: string, @Req() req: { user: { schoolId: string; roles: string[] } }) { this.service.assertAdmin(req.user.roles); return this.service.remove(id, req.user.schoolId); }
  @Post(':id/duplicate') duplicate(@Param('id') id: string, @Req() req: { user: { schoolId: string; id: string; roles: string[] } }) { this.service.assertAdmin(req.user.roles); return this.service.duplicate(id, req.user.schoolId, req.user.id); }
}
