import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { IdCardService } from './id-card.service';
import { IdCardTemplateController } from './id-card.controller';
import { IdCardGenerationController } from './id-card-generation.controller';
import { IdCardPublicController } from './id-card-public.controller';

@Module({ imports: [PrismaModule], providers: [IdCardService], controllers: [IdCardTemplateController, IdCardGenerationController, IdCardPublicController] })
export class IdCardsModule {}
