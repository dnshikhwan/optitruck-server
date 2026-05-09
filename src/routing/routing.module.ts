import { Module } from '@nestjs/common';
import { RoutingController } from './routing.controller';
import { RoutingService } from './routing.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RoutingJob } from './entities/routing-job.entity';
import { RoutingResult } from './entities/routing-result.entity';
import { RoutingProcessor } from './routing.processor';
import { DeliveryJobsModule } from 'src/delivery-jobs/delivery-jobs.module';
import { BullModule } from '@nestjs/bullmq';
import { DeliveryJobGateway } from 'src/delivery-jobs/gateways/delivery-job.gateway';

@Module({
  imports: [
    TypeOrmModule.forFeature([RoutingJob, RoutingResult]),
    DeliveryJobsModule,
    BullModule.registerQueue({ name: 'routing' }),
    BullModule.registerQueue({ name: 'packing' }),
    DeliveryJobGateway,
  ],
  controllers: [RoutingController],
  providers: [RoutingService, RoutingProcessor],
})
export class RoutingModule {}
