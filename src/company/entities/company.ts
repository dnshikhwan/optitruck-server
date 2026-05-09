import { Invitation } from 'src/auth/entities/invitation';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';
import { PackingJob } from 'src/packing/entities/packing_jobs.entity';
import { Shipment } from 'src/shipments/entities/shipment.entity';
import { Truck } from 'src/trucks/entities/truck.entity';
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

@Entity('companies')
export class Company {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @CreateDateColumn()
  createdAt: Date;

  @OneToMany(() => User, (user) => user.company)
  users: User[];

  @OneToMany(() => Truck, (truck) => truck.company)
  trucks: Truck[];

  @OneToMany(() => Invitation, (invitation) => invitation.company)
  invitations: Invitation[];

  @OneToMany(() => Shipment, (shipment) => shipment.company)
  shipments: Shipment[];

  @OneToMany(() => PackingJob, (packing_jobs) => packing_jobs.company)
  packingJobs: PackingJob[];

  @OneToMany(() => DeliveryJob, (delivery_job) => delivery_job.company)
  delivery_jobs: DeliveryJob[];

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  warehouseLat: number | null;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  warehouseLng: number | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
