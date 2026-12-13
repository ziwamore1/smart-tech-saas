import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export const DATA_SNAPSHOT_CATEGORIES = [
  'SCHOOL_PROFILE',
  'ENROLLMENT',
  'ATTENDANCE',
  'STAFF_AGGREGATE',
  'ACADEMIC_AGGREGATE',
] as const;

export class CreateDataCatalogueEntryDto {
  @IsString()
  @MaxLength(60)
  @Matches(/^[A-Z][A-Z0-9_]*$/)
  code: string;

  @IsString()
  @MaxLength(160)
  name: string;

  @IsString()
  @MaxLength(60)
  category: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @MaxLength(80)
  sourceModule: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sourceModel?: string;

  @IsOptional()
  @IsIn(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'])
  sensitivity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  version?: string;
}

export class CreateDataMappingDto {
  @IsString()
  @MaxLength(120)
  sourceField: string;

  @IsString()
  @MaxLength(120)
  targetField: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  transformation?: string;
}

export class GenerateDataSnapshotDto {
  @IsIn(DATA_SNAPSHOT_CATEGORIES)
  category: (typeof DATA_SNAPSHOT_CATEGORIES)[number];

  @IsDateString()
  periodStart: string;

  @IsDateString()
  periodEnd: string;

  @IsOptional()
  @IsUUID()
  academicYearId?: string;

  @IsOptional()
  @IsUUID()
  termId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class ReviewDataSnapshotDto {
  @IsIn(['VERIFIED', 'REJECTED'])
  verificationStatus: 'VERIFIED' | 'REJECTED';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
