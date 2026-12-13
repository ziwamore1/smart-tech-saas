import {
  ArrayUnique,
  Equals,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export const REPORT_REVIEW_ACTIONS = ['RETURN', 'ACCEPT'] as const;

export class CreateInstitutionalReportRequestDto {
  @IsUUID()
  reportDefinitionVersionId: string;

  @IsOptional()
  @IsUUID()
  scheduleId?: string;

  @IsUUID()
  districtId: string;

  @IsString()
  @MaxLength(180)
  title: string;

  @IsString()
  @MaxLength(120)
  periodLabel: string;

  @IsDateString()
  periodStart: string;

  @IsDateString()
  periodEnd: string;

  @IsDateString()
  dueAt: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  instructions?: string;
}

export class GenerateReportRequestTargetsDto {
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  schoolIds?: string[];
}

export class SaveReportDraftDto {
  @IsObject()
  payload: Record<string, unknown>;
}

export class SubmitReportTargetDto {
  @IsBoolean()
  @Equals(true)
  confirm: boolean;
}

export class ReviewReportTargetDto {
  @IsIn(REPORT_REVIEW_ACTIONS)
  action: (typeof REPORT_REVIEW_ACTIONS)[number];

  @ValidateIf((dto: ReviewReportTargetDto) => dto.action === 'RETURN')
  @IsString()
  @MaxLength(4000)
  notes?: string;
}
