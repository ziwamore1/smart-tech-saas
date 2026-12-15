import { IsArray, IsDateString, IsEmail, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class CreateOrganisationDto {
  @IsString() @MaxLength(40) code: string;
  @IsString() @MaxLength(160) name: string;
  @IsIn(['NATIONAL', 'PROVINCIAL', 'DISTRICT']) kind: string;
  @IsOptional() @IsUUID() countryId?: string;
  @IsOptional() @IsUUID() provinceId?: string;
  @IsOptional() @IsUUID() districtId?: string;
}

export class UpdateOrganisationBrandingDto {
  @IsOptional() @IsIn(['civic-hybrid', 'transparent-civic', 'miombo-nature', 'kafue-wetlands', 'custom']) themeId?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-fA-F]{6}$/) primary?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-fA-F]{6}$/) accent?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-fA-F]{6}$/) background?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-fA-F]{6}$/) surface?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) dashboardWidgets?: string[];
}

export class CreateOfficeDto {
  @IsUUID() organisationId: string;
  @IsString() @MaxLength(40) code: string;
  @IsString() @MaxLength(160) name: string;
  @IsIn(['PEO', 'DEBS', 'OTHER']) officeType: string;
}

export class CreateDeskDto {
  @IsUUID() officeId: string;
  @IsString() @MaxLength(40) code: string;
  @IsString() @MaxLength(160) name: string;
  @IsOptional() @IsString() @MaxLength(500) responsibility?: string;
}

export class CreateOfficerAssignmentDto {
  @IsUUID() userId: string;
  @IsUUID() officeId: string;
  @IsOptional() @IsUUID() deskId?: string;
  @IsOptional() @IsIn(['PRIMARY', 'ACTING']) assignmentType?: string;
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsDateString() effectiveFrom?: string;
  @IsOptional() @IsDateString() effectiveTo?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
}

export class CreateOfficerAccountDto {
  @IsString() @MaxLength(80) firstName: string;
  @IsString() @MaxLength(80) lastName: string;
  @IsEmail() email: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(80) username?: string;
  @IsUUID() officeId: string;
  @IsOptional() @IsUUID() deskId?: string;
  @IsOptional() @IsIn(['PRIMARY', 'ACTING']) assignmentType?: string;
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) permissions?: string[];
}
