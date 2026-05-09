import { Module } from '@nestjs/common';
import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DriverAssignment } from './entities/driver_assignment.entity';
import { User } from 'src/users/entities/user.entity';
import { ShipmentsModule } from 'src/shipments/shipments.module';
import { DeliveryJobsModule } from 'src/delivery-jobs/delivery-jobs.module';
import { TrucksModule } from 'src/trucks/trucks.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([DriverAssignment, User]),
    DeliveryJobsModule,
    ShipmentsModule,
    TrucksModule,
  ],
  controllers: [DriversController],
  providers: [DriversService],
})
export class DriversModule {}
