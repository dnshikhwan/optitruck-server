import { Company } from 'src/company/entities/company';
import { DriverAssignment } from 'src/drivers/entities/driver_assignment.entity';
import { AlgorithmResult } from 'src/packing/entities/algorithm_result.entity';
import { PackingJob } from 'src/packing/entities/packing_jobs.entity';
import { RoutingJob } from 'src/routing/entities/routing-job.entity';
import { Shipment } from 'src/shipments/entities/shipment.entity';
import { Truck } from 'src/trucks/entities/truck.entity';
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
  UpdateDateColumn,
} from 'typeorm';

export enum DeliveryJobStatus {
  DRAFT = 'draft',
  PENDING = 'pending', // created, waiting for optimization
  OPTIMIZING = 'optimizing', // algorithms running
  READY = 'ready', // optimization done, awaiting driver
  ASSIGNED = 'assigned', // driver assigned
  IN_TRANSIT = 'in_transit', // truck on the road
  DELIVERED = 'delivered', // all drop points completed
  CANCELLED = 'cancelled',
}

@Entity('delivery_jobs')
export class DeliveryJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Company, (company) => company.delivery_jobs)
  company: Company;

  @ManyToOne(() => Truck, (truck) => truck.delivery_jobs)
  truck: Truck;

  @ManyToOne(() => User, (user) => user.delivery_jobs)
  created_by: User;

  @Column({
    type: 'enum',
    enum: DeliveryJobStatus,
    default: DeliveryJobStatus.PENDING,
  })
  status: DeliveryJobStatus;

  @OneToOne(() => AlgorithmResult)
  @JoinColumn({ name: 'selected_packing_result_id' })
  selectedResult: AlgorithmResult;

  // one delivery job has one packing job (loading optimization)
  // in the future: one routing job will also live here
  @OneToOne(() => PackingJob, (packingJob) => packingJob.deliveryJob, {
    onDelete: 'CASCADE',
  })
  packingJob: PackingJob;

  @OneToMany(() => Shipment, (shipment) => shipment.deliveryJob, {
    onDelete: 'SET NULL',
  })
  shipments: Shipment[];

  @OneToMany(() => DriverAssignment, (assignment) => assignment.deliveryJob, {
    onDelete: 'CASCADE',
  })
  driverAssignments: DriverAssignment[];

  @OneToOne(() => RoutingJob, (routingJob) => routingJob.deliveryJob)
  routingJob: RoutingJob;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
