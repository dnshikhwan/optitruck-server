import { Company } from 'src/company/entities/company';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';
import { User } from 'src/users/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { RoutingResult } from './routing-result.entity';

export enum RoutingJobStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Entity('routing_jobs')
export class RoutingJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: RoutingJobStatus,
    default: RoutingJobStatus.PENDING,
  })
  status: RoutingJobStatus;

  @ManyToOne(() => Company)
  @JoinColumn({ name: 'companyId' })
  company: Company;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'triggeredById' })
  triggeredBy: User;

  @OneToOne(() => DeliveryJob, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'deliveryJobId' })
  deliveryJob: DeliveryJob;

  @OneToOne(() => RoutingResult, (result) => result.routingJob)
  routingResult: RoutingResult;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date | null;
}
