import { Company } from 'src/company/entities/company';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';
import { User } from 'src/users/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum AssignmentStatus {
  ASSIGNED = 'ASSIGNED', // manager assigned, driver hasn't seen it yet
  ACKNOWLEDGED = 'ACKNOWLEDGED', // driver confirmed they received the job
  LOADING = 'LOADING', // driver is actively loading the truck
  IN_TRANSIT = 'IN_TRANSIT', // truck is on the road
  DELIVERED = 'DELIVERED', // shipment completed
  CANCELLED = 'CANCELLED', // assignment was cancelled by manager
}

@Entity('driver_assignments')
export class DriverAssignment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, (user) => user.driverAssignments)
  driver: User;

  @ManyToOne(
    () => DeliveryJob,
    (deliveryJob) => deliveryJob.driverAssignments,
    { onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'delivery_job_id' })
  deliveryJob: DeliveryJob;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'assigned_by_id' })
  assignedBy: User;

  @ManyToOne(() => Company)
  @JoinColumn({ name: 'company_id' })
  company: Company;

  @Column({
    type: 'enum',
    enum: AssignmentStatus,
    default: AssignmentStatus.ASSIGNED,
  })
  status: AssignmentStatus;

  @CreateDateColumn()
  assigned_at: Date;

  @Column({ nullable: true })
  acknowledged_at: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
