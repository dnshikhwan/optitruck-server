import { Module } from '@nestjs/common';
import { DeliveryJobsController } from './delivery-jobs.controller';
import { DeliveryJobsService } from './delivery-jobs.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeliveryJob } from './entities/delivery-job.entity';
import { ShipmentsModule } from 'src/shipments/shipments.module';
import { PackingJob } from 'src/packing/entities/packing_jobs.entity';
import { BullModule } from '@nestjs/bullmq';
import { RoutingJob } from 'src/routing/entities/routing-job.entity';
import { DeliveryJobGateway } from './gateways/delivery-job.gateway';
import { TrucksModule } from 'src/trucks/trucks.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([DeliveryJob, PackingJob, RoutingJob]),
    BullModule.registerQueue({ name: 'packing' }),
    BullModule.registerQueue({ name: 'routing' }),
    ShipmentsModule,
  ],
  controllers: [DeliveryJobsController],
  providers: [DeliveryJobsService, DeliveryJobGateway],
  exports: [DeliveryJobsService, DeliveryJobGateway],
})
export class DeliveryJobsModule {}
