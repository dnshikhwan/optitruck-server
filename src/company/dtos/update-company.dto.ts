import { IsNumber, IsOptional, IsString } from 'class-validator';

export class UpdateCompanyDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsNumber()
  warehouseLat?: number;

  @IsOptional()
  @IsNumber()
  warehouseLng?: number;
}
