import { Module } from '@nestjs/common';
import { DistrictPlatformController } from './district-platform.controller';
import { DistrictPlatformService } from './district-platform.service';
import { AdministrativeScopeController } from './administrative-scope.controller';
import { DataExchangeController } from './data-exchange.controller';
import { DataExchangeService } from './data-exchange.service';

@Module({
  controllers: [DistrictPlatformController, AdministrativeScopeController, DataExchangeController],
  providers: [DistrictPlatformService, DataExchangeService],
  exports: [DistrictPlatformService, DataExchangeService],
})
export class DistrictPlatformModule {}
