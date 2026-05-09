import { IsUUID } from 'class-validator';

export class AssignDriverDto {
  @IsUUID()
  delivery_job_id: string;

  @IsUUID()
  driver_id: string;
}
