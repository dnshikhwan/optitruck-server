import { IsString } from 'class-validator';
import { AssignmentStatus } from '../entities/driver_assignment.entity';

export class UpdateAssignmentStatusDto {
  @IsString()
  status: AssignmentStatus;
}
