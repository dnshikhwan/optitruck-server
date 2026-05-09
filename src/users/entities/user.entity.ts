import { Exclude } from 'class-transformer';
import { Company } from 'src/company/entities/company';
import { DeliveryJob } from 'src/delivery-jobs/entities/delivery-job.entity';
import { DriverAssignment } from 'src/drivers/entities/driver_assignment.entity';
import { PackingJob } from 'src/packing/entities/packing_jobs.entity';
import { Shipment } from 'src/shipments/entities/shipment.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum Role {
  MANAGER = 'manager',
  DRIVER = 'driver',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  first_name: string;

  @Column()
  last_name: string;

  @Column()
  email: string;

  @Column({ type: 'enum', enum: Role, default: Role.MANAGER })
  role: Role;

  @Exclude({ toPlainOnly: true })
  @Column()
  password: string;

  @ManyToOne(() => Company, (company) => company.users)
  company: Company;

  @OneToMany(() => Shipment, (shipment) => shipment.created_by)
  shipments: Shipment[];

  @Exclude({ toPlainOnly: true })
  @Column({ type: 'text', nullable: true, default: null })
  hashedRefreshToken: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @OneToMany(() => PackingJob, (packing_jobs) => packing_jobs.triggered_by)
  packingJobs: PackingJob[];

  @OneToMany(
    () => DriverAssignment,
    (driverAssignment) => driverAssignment.driver,
  )
  driverAssignments: DriverAssignment[];

  @OneToMany(() => DeliveryJob, (delivery_job) => delivery_job.created_by)
  delivery_jobs: DeliveryJob[];

  @UpdateDateColumn()
  updatedAt: Date;
}
