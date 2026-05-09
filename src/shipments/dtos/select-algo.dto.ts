import { IsUUID } from 'class-validator';

export class SelectAlgoDto {
  @IsUUID()
  selected_algo_id: string;
}
