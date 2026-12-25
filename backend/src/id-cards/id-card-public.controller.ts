import { Controller, Get, Param } from '@nestjs/common';
import { IdCardService } from './id-card.service';

@Controller('public/student-verification')
export class IdCardPublicController {
  constructor(private readonly service: IdCardService) {}
  @Get(':uuid') verify(@Param('uuid') uuid: string) { return this.service.verify(uuid); }
}
