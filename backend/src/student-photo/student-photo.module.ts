import { Module } from '@nestjs/common';
import { StudentPhotoController } from './student-photo.controller';
import { StudentPhotoService } from './student-photo.service';
import { PrismaModule } from '../prisma/prisma.module';
import { CloudinaryModule } from '../cloudinary/cloudinary.module';

@Module({
  imports: [PrismaModule, CloudinaryModule],
  controllers: [StudentPhotoController],
  providers: [StudentPhotoService],
  exports: [StudentPhotoService],
})
export class StudentPhotoModule {}
