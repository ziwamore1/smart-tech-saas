import { IsDateString, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';

export class CreateCountryDto {
  @IsString()
  @Length(2, 3)
  @Matches(/^[A-Za-z]{2,3}$/)
  code: string;

  @IsString()
  @MaxLength(160)
  name: string;
}

export class CreateProvinceDto {
  @IsUUID()
  countryId: string;

  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  code: string;

  @IsString()
  @MaxLength(160)
  name: string;
}

export class CreateDistrictDto {
  @IsUUID()
  provinceId: string;

  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  code: string;

  @IsString()
  @MaxLength(160)
  name: string;
}

export class CreateZoneDto {
  @IsUUID()
  districtId: string;

  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  code: string;

  @IsString()
  @MaxLength(160)
  name: string;
}

export class AssignSchoolDto {
  @IsUUID()
  districtId: string;

  @IsOptional()
  @IsUUID()
  zoneId?: string;

  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
