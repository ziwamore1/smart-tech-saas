import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AdmissionNumberModule } from '../admission-number/admission-number.module';
import { AcademicTransitionController } from './academic-transition.controller';
import { AcademicTransitionService } from './academic-transition.service';

@Module({
  imports: [PrismaModule, AdmissionNumberModule],
  controllers: [AcademicTransitionController],
  providers: [AcademicTransitionService],
  exports: [AcademicTransitionService],
})
export class AcademicTransitionModule {}
