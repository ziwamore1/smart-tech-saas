import { IsDateString, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';

export class CreateCountryDto {
  @IsString()
  @Length(2, 3)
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
