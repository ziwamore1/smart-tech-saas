import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AiClient } from './client';
import { AiAdminController } from './ai-admin.controller';

@Global()
@Module({ imports: [PrismaModule], providers: [AiClient], controllers: [AiAdminController], exports: [AiClient] })
export class AiModule {}
