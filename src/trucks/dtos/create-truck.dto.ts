import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsOptional,
  IsNumber,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { DoorSide } from '../entities/truck.entity';

export class CreateTruckDto {
  @IsString()
  @IsNotEmpty()
  model: string;

  @IsString()
  @IsNotEmpty()
  license_plate: string;

  // @Type(() => Number) tells class-transformer to coerce incoming values to Number
  // even when they arrive as strings (which they will, from your frontend toFixed).
  // @IsNumber({ maxDecimalPlaces: 2 }) enforces the same precision your DB column uses.
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  length_cm: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  width_cm: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  height_cm: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.1)
  max_weight_kg: number;

  @IsOptional()
  @IsEnum(DoorSide)
  door_side?: DoorSide;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1)
  cog_min_ratio?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1)
  cog_max_ratio?: number;
}
