import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, Queue } from 'bullmq';
import { RoutingJob, RoutingJobStatus } from './entities/routing-job.entity';
import { Repository } from 'typeorm';
import { RoutingResult } from './entities/routing-result.entity';
import { DeliveryJobsService } from 'src/delivery-jobs/delivery-jobs.service';
import { NotFoundException } from '@nestjs/common';
import { RouteStop } from './routing.types';
import { nearestNeighbor } from './algorithms/nearest-neighbor';
import { twoOpt } from './algorithms/two-opt';
import { DeliveryJobStatus } from 'src/delivery-jobs/entities/delivery-job.entity';
import { DeliveryJobGateway } from 'src/delivery-jobs/gateways/delivery-job.gateway';

export interface RoutingJobPayload {
  routingJobId: string;
  deliveryJobId: string;
}

@Processor('routing', {
  concurrency: 5,
  lockDuration: 300000,
  stalledInterval: 30000,
})
export class RoutingProcessor extends WorkerHost {
  constructor(
    @InjectRepository(RoutingJob)
    private readonly routingJobRepo: Repository<RoutingJob>,
    @InjectRepository(RoutingResult)
    private readonly routingResultRepo: Repository<RoutingResult>,
    private readonly deliveryJobsService: DeliveryJobsService,
    @InjectQueue('packing') private packingQueue: Queue,
    private readonly deliveryJobGateway: DeliveryJobGateway,
  ) {
    super();
  }

  async process(job: Job<RoutingJobPayload>): Promise<void> {
    const { routingJobId, deliveryJobId } = job.data;

    await this.routingJobRepo.update(routingJobId, {
      status: RoutingJobStatus.RUNNING,
    });

    try {
      const deliveryJob =
        await this.deliveryJobsService.findById(deliveryJobId);

      if (!deliveryJob) throw new NotFoundException('Delivery job not found');

      this.deliveryJobGateway.emitStatusUpdate(deliveryJobId, {
        jobId: deliveryJobId,
        status: DeliveryJobStatus.OPTIMIZING,
      });

      await this.deliveryJobsService.updateStatus(
        deliveryJob.id,
        DeliveryJobStatus.OPTIMIZING,
      );

      const company = deliveryJob.company;

      if (!company.warehouseLat || !company.warehouseLng) {
        throw new Error('Company warehouse coordinates are not set');
      }

      const shipmentsWithoutCoords = deliveryJob.shipments.filter(
        (s) => s.lat === null || s.lng === null,
      );

      if (shipmentsWithoutCoords.length > 0) {
        throw new Error(
          `Cannot route: ${shipmentsWithoutCoords.length} shipment(s) missing coordinates: ${shipmentsWithoutCoords.map((s) => s.id).join(', ')}`,
        );
      }

      const stops: RouteStop[] = deliveryJob.shipments
        .filter((s) => s.lat !== null && s.lng !== null)
        .map((s) => ({
          shipmentId: s.id,
          lat: Number(s.lat),
          lng: Number(s.lng),
          dropPoint: s.drop_point,
        }));

      const warehouse = {
        lat: Number(company.warehouseLat),
        lng: Number(company.warehouseLng),
      };

      const start = performance.now();
      const nnResult = nearestNeighbor({ warehouse, stops });
      const twoOptResult = twoOpt({ warehouse, stops }, nnResult.orderedStops);
      const end = performance.now();

      const executionTimeMs = Math.round(end - start);

      await this.routingResultRepo.save({
        routingJobId,
        totalDistanceKm: twoOptResult.totalDistanceKm,
        nnDistanceKm: nnResult.totalDistanceKm,
        executionTimeMs,
        stopSequence: twoOptResult.orderedStops,
      });

      await this.routingJobRepo.update(routingJobId, {
        status: RoutingJobStatus.COMPLETED,
        completedAt: new Date(),
      });
    } catch (error) {
      await this.routingJobRepo.update(routingJobId, {
        status: RoutingJobStatus.FAILED,
      });
      throw error;
    }
  }

  @OnWorkerEvent('completed')
  async onComplete(job: Job<RoutingJobPayload>) {
    const { deliveryJobId, routingJobId } = job.data;

    const deliveryJob = await this.deliveryJobsService.findById(deliveryJobId);
    if (!deliveryJob) throw new Error('Error finding delivery job');

    const routingResult = await this.routingResultRepo.findOne({
      where: {
        routingJob: {
          id: routingJobId,
        },
      },
    });

    // enqueue packing - run in background
    await this.packingQueue.add('packing', {
      packingJobId: deliveryJob.packingJob.id,
      stopSequence: routingResult?.stopSequence ?? [],
    });
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error) {
    console.error(`Job ${job.id} failed with error:`, error.message);
  }
}
