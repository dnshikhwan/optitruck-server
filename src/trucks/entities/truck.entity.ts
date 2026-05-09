import { Company } from 'src/company/entities/company';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum TruckStatus {
  ACTIVE = 'active',
  IN_USE = 'in_use',
  OUT_OF_SERVICE = 'out_of_service',
}

export enum DoorSide {
  REAR = 'rear',
}

@Entity('trucks')
export class Truck {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  model: string;

  @Column()
  license_plate: string;

  @Column({ type: 'enum', enum: TruckStatus, default: TruckStatus.ACTIVE })
  status: TruckStatus;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
  })
  length_cm: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
  })
  width_cm: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
  })
  height_cm: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
  })
  max_weight_kg: number;

  @Column({ type: 'enum', enum: DoorSide, default: DoorSide.REAR })
  door_side: DoorSide;
  // Determines the "unload axis" for LIFO. REAR is the default for virtually all box trucks.

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 0.35 })
  cog_min_ratio: number;
  // Acceptable CoG lower bound, as fraction of cargo length measured from the front.

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 0.65 })
  cog_max_ratio: number;

  @ManyToOne(() => Company, (company) => company.trucks)
  company: Company;

  @OneToMany(() => DeliveryJob, (delivery_job) => delivery_job.truck)
  delivery_jobs: DeliveryJob[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
