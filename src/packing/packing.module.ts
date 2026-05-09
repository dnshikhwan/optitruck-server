import { Module } from '@nestjs/common';
import { PackingController } from './packing.controller';
import { PackingService } from './packing.service';
import { PackingProcessor } from './packing.processor';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PackingJob } from './entities/packing_jobs.entity';
import { ShipmentsModule } from 'src/shipments/shipments.module';
import { AlgorithmResult } from './entities/algorithm_result.entity';
import { PlacedItem } from './entities/placed_item.entity';
import { DeliveryJobsModule } from 'src/delivery-jobs/delivery-jobs.module';
import { DeliveryJobGateway } from 'src/delivery-jobs/gateways/delivery-job.gateway';

@Module({
  imports: [
    TypeOrmModule.forFeature([PackingJob, AlgorithmResult, PlacedItem]),
    DeliveryJobsModule,
    ShipmentsModule,
    DeliveryJobGateway,
  ],
  controllers: [PackingController],
  providers: [PackingService, PackingProcessor],
})
export class PackingModule {}
