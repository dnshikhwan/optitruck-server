import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PackingJob } from './packing_jobs.entity';
import { PlacedItem } from './placed_item.entity';

export enum Algorithm {
  GREEDY_SEARCH = 'greedy_search',
  H1 = 'h1',
  BOTTOM_LEFT_FILL = 'bottom_left_fill',
  EXTREME_POINT = 'extreme_point',
  GRASP_VND = 'grasp_vnd',
}

export enum AlgorithmStatus {
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Entity('algorithm_results')
export class AlgorithmResult {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PackingJob, (packingJob) => packingJob.algorithmResults, {
    onDelete: 'CASCADE',
  })
  packingJob: PackingJob;

  @Column({ type: 'enum', enum: Algorithm })
  algorithm: Algorithm;

  @Column({
    type: 'enum',
    enum: AlgorithmStatus,
    default: AlgorithmStatus.RUNNING,
  })
  status: AlgorithmStatus;

  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true })
  execution_time_ms: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true })
  volume_utilization: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true })
  weight_utilization: number;

  @Column({ type: 'int', nullable: true })
  items_packed: number;

  @Column({ type: 'int' })
  items_total: number;

  @Column('uuid', {
    array: true,
    nullable: true,
  })
  unpacked_item_ids: string[];

  @OneToMany(() => PlacedItem, (placedItem) => placedItem.algorithm_result, {
    onDelete: 'CASCADE',
  })
  placedItems: PlacedItem[];

  @Column({ type: 'boolean', default: false })
  lifo_ok: boolean;

  @Column({ type: 'int', default: 0 })
  lifo_violations: number;

  @Column({ type: 'boolean', default: false })
  support_ok: boolean;

  @Column({ type: 'decimal', precision: 5, scale: 4, nullable: true })
  avg_support_ratio: number | null;
  // Average fraction of base area supported across all placed items.

  @Column({ type: 'boolean', default: false })
  fragility_ok: boolean;

  @Column({ type: 'int', default: 0 })
  fragility_violations: number;

  @Column({ type: 'boolean', default: false })
  cog_ok: boolean;

  @Column({ type: 'decimal', precision: 5, scale: 4, nullable: true })
  cog_ratio: number | null;

  @CreateDateColumn()
  createdAt: Date;
}
