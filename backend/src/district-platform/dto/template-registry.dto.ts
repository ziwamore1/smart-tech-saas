import {
  IsArray,
  IsDateString,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export const DEFINITION_SCOPE_TYPES = ['SCHOOL', 'DISTRICT', 'PROVINCE', 'NATIONAL'] as const;
export const REPORTING_FREQUENCIES = ['ANNUAL', 'TERM', 'MONTHLY', 'ADHOC'] as const;

export class CreateInstitutionalReportDefinitionDto {
  @IsString()
  @MaxLength(80)
  @Matches(/^[A-Z][A-Z0-9_]*$/)
  code: string;

  @IsString()
  @MaxLength(180)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(DEFINITION_SCOPE_TYPES)
  ownerScopeType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sourceCatalogueCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  departmentCode?: string;

  @IsOptional()
  @IsIn(['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'])
  sensitivity?: string;
}

export class CreateInstitutionalReportVersionDto {
  @IsObject()
  schema: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  fieldMappings?: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  validationRules?: unknown[];

  @IsOptional()
  @IsUUID()
  workflowVersionId?: string;
}

export class CreateReportingScheduleDto {
  @IsString()
  @MaxLength(80)
  @Matches(/^[A-Z][A-Z0-9_]*$/)
  code: string;

  @IsString()
  @MaxLength(180)
  name: string;

  @IsIn(REPORTING_FREQUENCIES)
  frequency: (typeof REPORTING_FREQUENCIES)[number];

  @IsOptional()
  @IsIn(DEFINITION_SCOPE_TYPES)
  targetLevel?: string;

  @IsObject()
  periodRule: Record<string, unknown>;

  @IsObject()
  dueRule: Record<string, unknown>;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsDateString()
  effectiveTo?: string;
}

export class CreateWorkflowDefinitionDto {
  @IsString()
  @MaxLength(80)
  @Matches(/^[A-Z][A-Z0-9_]*$/)
  code: string;

  @IsString()
  @MaxLength(180)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsIn(DEFINITION_SCOPE_TYPES)
  scopeType?: string;
}

export class CreateWorkflowVersionDto {
  @IsObject()
  stages: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  transitions?: unknown[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
