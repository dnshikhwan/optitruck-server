import { IsUUID } from 'class-validator';

export class SelectResultDto {
  @IsUUID()
  algorithm_result_id: string;
}
