import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { RoutingJob } from './routing-job.entity';

export interface RouteStop {
  shipmentId: string;
  lat: number;
  lng: number;
  dropPoint: string;
}

@Entity('routing_results')
export class RoutingResult {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  routingJobId: string;

  @OneToOne(() => RoutingJob, (job) => job.routingResult, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'routingJobId' })
  routingJob: RoutingJob;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  totalDistanceKm: number;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  nnDistanceKm: number;

  @Column()
  executionTimeMs: number;

  @Column({ type: 'jsonb' })
  stopSequence: RouteStop[];

  @CreateDateColumn()
  createdAt: Date;
}
