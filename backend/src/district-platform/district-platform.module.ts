import { Module } from '@nestjs/common';
import { DistrictPlatformController } from './district-platform.controller';
import { DistrictPlatformService } from './district-platform.service';
import { AdministrativeScopeController } from './administrative-scope.controller';

@Module({
  controllers: [DistrictPlatformController, AdministrativeScopeController],
  providers: [DistrictPlatformService],
  exports: [DistrictPlatformService],
})
export class DistrictPlatformModule {}
