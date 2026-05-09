import { IsArray, IsNotEmpty, IsUUID } from 'class-validator';

export class CreateDeliveryJobDto {
  @IsArray()
  @IsNotEmpty({ each: true })
  @IsUUID('all', { each: true })
  shipment_ids: string[];

  @IsUUID()
  truck_id: string;
}
