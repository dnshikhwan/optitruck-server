import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsHexColor,
  IsNumber,
  IsOptional,
  IsPhoneNumber,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ShipmentStatus } from '../entities/shipment.entity';
import {
  FragilityLevel,
  HandlingCategory,
} from '../entities/shipment_items.entity';

class ShipmentItemDto {
  @IsString()
  name: string;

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
  weight_kg: number;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  quantity: number;

  @IsHexColor()
  color_hex: string;

  // New: orientation
  @IsBoolean()
  this_side_up: boolean;

  @IsBoolean()
  allow_horizontal_rotation: boolean;

  // New: load bearing
  @IsBoolean()
  is_stackable: boolean;

  @Type(() => Number)
  @IsEnum(FragilityLevel)
  fragility: FragilityLevel;

  // Optional because the frontend sends null when the user hasn't specified.
  // We use IsOptional rather than nullable because class-validator's IsOptional
  // already treats null as "skip further validation", matching our intent.
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  max_stack_weight_kg?: number | null;

  // New: classification
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  priority: number;

  @IsEnum(HandlingCategory)
  handling_category: HandlingCategory;
}

export class CreateShipmentDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  status?: ShipmentStatus;

  @IsString()
  notes: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ShipmentItemDto)
  shipping_items: ShipmentItemDto[];

  @IsDate()
  @Type(() => Date)
  scheduled_at: Date;

  @IsString()
  drop_point: string;

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsString()
  customerName: string;

  @IsString()
  @Matches(/^\+?[1-9]\d{1,14}$/, { message: 'Phone must be valid' })
  customerPhone: string;
}
