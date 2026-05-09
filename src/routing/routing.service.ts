import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { RoutingJob, RoutingJobStatus } from './entities/routing-job.entity';
import { RoutingResult } from './entities/routing-result.entity';

@Injectable()
export class RoutingService {
  constructor(
    @InjectRepository(RoutingJob)
    private readonly routingJobRepo: Repository<RoutingJob>,
    @InjectRepository(RoutingResult)
    private readonly routingResultRepo: Repository<RoutingResult>,
    @InjectQueue('routing')
    private readonly routingQueue: Queue,
  ) {}

  async findByDeliveryJob(deliveryJobId: string) {
    return this.routingJobRepo.findOne({
      where: {
        deliveryJob: {
          id: deliveryJobId,
        },
      },
      relations: { routingResult: true },
    });
  }

  async retrigger(deliveryJobId: string, userId: string, companyId: string) {
    const existing = await this.routingJobRepo.findOne({
      where: {
        deliveryJob: {
          id: deliveryJobId,
        },
      },
    });

    if (existing) {
      await this.routingJobRepo.delete({ id: existing.id });
    }

    const routingJob = this.routingJobRepo.create({
      deliveryJob: { id: deliveryJobId },
      company: { id: companyId },
      triggeredBy: { id: userId },
      status: RoutingJobStatus.PENDING,
    });
    await this.routingJobRepo.save(routingJob);

    await this.routingQueue.add('routing', {
      routingJobId: routingJob.id,
      deliveryJobId,
    });

    return routingJob;
  }

  async getResult(deliveryJobId: string) {
    const routingJob = await this.routingJobRepo.findOne({
      where: {
        deliveryJob: {
          id: deliveryJobId,
        },
      },
      relations: { routingResult: true },
    });

    if (!routingJob) {
      throw new NotFoundException('No routing job found for this delivery job');
    }

    return routingJob;
  }
}
