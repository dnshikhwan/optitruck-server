import { Company } from 'src/company/entities/company';
import { User } from 'src/users/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AlgorithmResult } from './algorithm_result.entity';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';

export enum PackingJobStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Entity('packing_jobs')
export class PackingJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Company, (company) => company.packingJobs, {
    onDelete: 'CASCADE',
  })
  company: Company; // for multi-tenancy, to identify which company this job belongs to

  @Column({
    type: 'enum',
    enum: PackingJobStatus,
    default: PackingJobStatus.PENDING,
  })
  status: PackingJobStatus;

  @ManyToOne(() => User, (user) => user.packingJobs, {
    onDelete: 'CASCADE',
  })
  triggered_by: User; // user id who triggered the packing job

  @OneToMany(
    () => AlgorithmResult,
    (algorithmResult) => algorithmResult.packingJob,
    { onDelete: 'CASCADE' },
  )
  algorithmResults: AlgorithmResult[];

  // belongs to one delivery job
  @OneToOne(() => DeliveryJob, (deliveryJob) => deliveryJob.packingJob, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'delivery_job_id' })
  deliveryJob: DeliveryJob;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date;
}
