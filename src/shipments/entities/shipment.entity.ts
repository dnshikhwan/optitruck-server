import { Company } from 'src/company/entities/company';
import { User } from 'src/users/entities/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ShipmentItems } from './shipment_items.entity';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';

export enum ShipmentStatus {
  DRAFT = 'draft',
  PENDING = 'pending',
  READY = 'ready',
  DELIVERED = 'delivered',
  CANCELLED = 'cancelled',
}

@Entity('shipments')
export class Shipment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @ManyToOne(() => Company, (company) => company.shipments)
  company: Company;

  @ManyToOne(() => User, (user) => user.shipments)
  created_by: User;

  @Column({
    type: 'enum',
    enum: ShipmentStatus,
    default: ShipmentStatus.PENDING,
  })
  status: ShipmentStatus;

  @Column('text')
  notes: string;

  @Column({ type: 'timestamp' })
  scheduled_at: Date;

  @CreateDateColumn()
  createdAt: Date;

  @OneToMany(() => ShipmentItems, (shipment_items) => shipment_items.shipment, {
    onDelete: 'CASCADE',
  })
  shipment_items: ShipmentItems[];

  // nullable — shipment starts without a delivery job
  @ManyToOne(() => DeliveryJob, (deliveryJob) => deliveryJob.shipments, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  deliveryJob: DeliveryJob;

  @Column()
  drop_point: string;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  lat: number | null;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  lng: number | null;

  @Column()
  customerName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  customerPhone: string;

  @UpdateDateColumn()
  updatedAt: Date;
}
