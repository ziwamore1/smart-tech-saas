import { Module } from '@nestjs/common';
import { DistrictPlatformController } from './district-platform.controller';
import { DistrictPlatformService } from './district-platform.service';
import { AdministrativeScopeController } from './administrative-scope.controller';
import { DataExchangeController } from './data-exchange.controller';
import { DataExchangeService } from './data-exchange.service';
import { TemplateRegistryController } from './template-registry.controller';
import { TemplateRegistryService } from './template-registry.service';
import { ReportWorkflowController } from './report-workflow.controller';
import { ReportWorkflowService } from './report-workflow.service';
import { AdministrativeBrandingController } from './administrative-branding.controller';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [NotificationModule],
  controllers: [
    DistrictPlatformController,
    AdministrativeScopeController,
    DataExchangeController,
    TemplateRegistryController,
    ReportWorkflowController,
    AdministrativeBrandingController,
  ],
  providers: [
    DistrictPlatformService,
    DataExchangeService,
    TemplateRegistryService,
    ReportWorkflowService,
  ],
  exports: [
    DistrictPlatformService,
    DataExchangeService,
    TemplateRegistryService,
    ReportWorkflowService,
  ],
})
export class DistrictPlatformModule {}
