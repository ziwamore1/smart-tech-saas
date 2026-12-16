import { Module } from '@nestjs/common';
import { StaffRecordsController } from './staff-records.controller';
import { StaffRecordsService } from './staff-records.service';
import { StaffTemplateService } from './staff-template.service';
import { StaffExcelService } from './staff-excel.service';
import { StaffFieldAiService } from './staff-field-ai.service';
import { StaffSyncEngineModule } from '../../shared/staff-sync-engine/staff-sync-engine.module';
import { FeatureLockModule } from '../../feature-lock/feature-lock.module';
import { CloudinaryModule } from '../../cloudinary/cloudinary.module';

@Module({
  imports: [StaffSyncEngineModule, FeatureLockModule, CloudinaryModule],
  controllers: [StaffRecordsController],
  providers: [StaffRecordsService, StaffTemplateService, StaffExcelService, StaffFieldAiService],
  exports: [StaffRecordsService, StaffTemplateService, StaffExcelService, StaffFieldAiService],
})
export class StaffRecordsModule {}
