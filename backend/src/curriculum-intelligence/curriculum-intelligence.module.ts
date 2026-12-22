import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CurriculumIntelligenceController } from './curriculum-intelligence.controller';
import { CurriculumIntelligenceService } from './curriculum-intelligence.service';
import { CbcSyllabusUploadService } from './cbc-syllabus-upload.service';
import { PdfImportService } from './pdf-import.service';
import { AiContextService } from './ai-context.service';
import { ExaminationGeneratorService } from './examination-generator.service';
import { SbaManagementService } from './sba-management.service';
import { LessonPlanningService } from './lesson-planning.service';
import { AnalyticsService } from './analytics.service';
import { CieAdaptiveService } from './cie-adaptive.service';
import { AiExaminorService } from './ai-examinor.service';

@Module({
  imports: [PrismaModule],
  controllers: [CurriculumIntelligenceController],
  providers: [
    CurriculumIntelligenceService,
    CbcSyllabusUploadService,
    PdfImportService,
    AiContextService,
    ExaminationGeneratorService,
    SbaManagementService,
    LessonPlanningService,
    AnalyticsService,
    CieAdaptiveService,
    AiExaminorService,
  ],
  exports: [
    CurriculumIntelligenceService,
    AiContextService,
    ExaminationGeneratorService,
    SbaManagementService,
    LessonPlanningService,
    AnalyticsService,
    CieAdaptiveService,
    AiExaminorService,
  ],
})
export class CurriculumIntelligenceModule {}
