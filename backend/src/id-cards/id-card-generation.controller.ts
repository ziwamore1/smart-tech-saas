import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { IdCardService } from './id-card.service';

@Controller('id-cards')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'HOD')
export class IdCardGenerationController {
  constructor(private readonly service: IdCardService) {}
  @Post('preview') preview(@Body() body: { templateId: string; studentId: string }, @Req() req: { user: { schoolId: string } }) { return this.service.preview(body.templateId, body.studentId, req.user.schoolId); }
  @Post('preview-bulk') previewBulk(@Body() body: { templateId: string; studentIds: string[] }, @Req() req: { user: { schoolId: string } }) { return this.service.previewBulk(body.templateId, body.studentIds || [], req.user.schoolId); }
  @Post('generate-pdf') generate(@Body() body: { templateId: string; studentIds: string[]; layout?: 'front-back' | 'front-only' }, @Req() req: { user: { schoolId: string; id: string } }) { return this.service.generate(body.templateId, body.studentIds, 'PDF_BULK', req.user.schoolId, req.user.id, body.layout); }
}
