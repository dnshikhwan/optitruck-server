import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DeliveryJob, DeliveryJobStatus } from './entities/delivery-job.entity';
import { DataSource, Repository } from 'typeorm';
import { CreateDeliveryJobDto } from './dtos/create-delivery-job.dto';
import { ShipmentsService } from 'src/shipments/shipments.service';
import {
  PackingJob,
  PackingJobStatus,
} from 'src/packing/entities/packing_jobs.entity';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { SelectResultDto } from './dtos/select-result.dto';
import {
  RoutingJob,
  RoutingJobStatus,
} from 'src/routing/entities/routing-job.entity';
import { ShipmentStatus } from 'src/shipments/entities/shipment.entity';

@Injectable()
export class DeliveryJobsService {
  constructor(
    @InjectRepository(DeliveryJob)
    private readonly deliveryJobRepo: Repository<DeliveryJob>,
    private readonly shipmentsService: ShipmentsService,
    @InjectRepository(PackingJob)
    private readonly packingJobRepo: Repository<PackingJob>,
    @InjectQueue('packing') private readonly packingQueue: Queue,
    @InjectRepository(RoutingJob)
    private readonly routingJobRepo: Repository<RoutingJob>,
    @InjectQueue('routing') private readonly routingQueue: Queue,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async find() {
    return this.deliveryJobRepo.find({
      relations: {
        created_by: true,
        truck: true,
        shipments: {
          shipment_items: true,
        },
        packingJob: true,
      },
      order: {
        createdAt: 'DESC',
      },
    });
  }

  async findById(id: string) {
    return this.deliveryJobRepo.findOne({
      where: {
        id,
      },
      relations: {
        created_by: true,
        truck: true,
        shipments: {
          shipment_items: true,
        },
        packingJob: {
          algorithmResults: true,
        },
        selectedResult: true,
        driverAssignments: {
          driver: true,
        },
        company: true,
      },
    });
  }

  async create(createDeliveryJobDto: CreateDeliveryJobDto, req) {
    const companyId = req.user.companyId;
    const userId = req.user.userId;

    // create delivery job
    const deliveryJob = this.deliveryJobRepo.create({
      truck: {
        id: createDeliveryJobDto.truck_id,
      },
      company: {
        id: companyId,
      },
      created_by: {
        id: userId,
      },
      status: DeliveryJobStatus.PENDING,
    });
    await this.deliveryJobRepo.save(deliveryJob);

    // link shipments
    await this.shipmentsService.assignShipmentsToDeliveryJob(
      createDeliveryJobDto.shipment_ids,
      deliveryJob.id,
    );

    // auto-create packing job
    const packingJob = this.packingJobRepo.create({
      deliveryJob: {
        id: deliveryJob.id,
      },
      company: {
        id: companyId,
      },
      triggered_by: {
        id: userId,
      },
      status: PackingJobStatus.PENDING,
    });
    await this.packingJobRepo.save(packingJob);

    //auto create routing job
    const routingJob = this.routingJobRepo.create({
      deliveryJob: { id: deliveryJob.id },
      company: {
        id: companyId,
      },
      triggeredBy: {
        id: userId,
      },
      status: RoutingJobStatus.PENDING,
    });
    await this.routingJobRepo.save(routingJob);

    // enqueue routing
    await this.routingQueue.add('routing', {
      routingJobId: routingJob.id,
      deliveryJobId: deliveryJob.id,
    });

    return deliveryJob;
  }

  async updateStatus(id: string, status: DeliveryJobStatus) {
    const updated = await this.deliveryJobRepo.update({ id }, { status });
    return updated;
  }

  async selectResult(id: string, dto: SelectResultDto) {
    await this.deliveryJobRepo.update(
      { id },
      {
        selectedResult: {
          id: dto.algorithm_result_id,
        },
      },
    );
    return this.findById(id);
  }

  async delete(id: string) {
    const deliveryJob = await this.findById(id);

    if (!deliveryJob) throw new NotFoundException('Delivery job not found');

    // collect shipment ids before deleting
    const shipmentIds = deliveryJob.shipments.map((s) => s.id);

    // set shipments back to pending
    if (shipmentIds.length > 0) {
      await this.shipmentsService.updateManyStatus(
        shipmentIds,
        ShipmentStatus.PENDING,
      );
    }

    return this.deliveryJobRepo.delete(id);
  }

  async getDailyDeliveryJobsCount() {
    const rows = await this.dataSource.query<
      {
        day: string;
        count: string;
      }[]
    >(`select TO_CHAR(DATE_TRUNC('day', "createdAt"), 'Mon DD') AS day,
      COUNT(*)::int AS count
    FROM delivery_jobs dj 
    WHERE "createdAt" >= NOW() - interval '30 days'
    GROUP BY DATE_TRUNC('day', "createdAt")
    ORDER BY DATE_TRUNC('day', "createdAt") ASC`);

    return rows.map((row) => ({
      day: row.day,
      count: row.count,
    }));
  }
}
