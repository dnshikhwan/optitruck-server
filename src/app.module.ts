import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from './users/users.module';
import { User } from './users/entities/user.entity';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { PackingModule } from './packing/packing.module';
import { TrucksModule } from './trucks/trucks.module';
import { Truck } from './trucks/entities/truck.entity';
import { CacheModule } from '@nestjs/cache-manager';
import KeyvRedis from '@keyv/redis';
import { CompanyModule } from './company/company.module';
import { Company } from './company/entities/company';
import { Invitation } from './auth/entities/invitation';
import { ShipmentsModule } from './shipments/shipments.module';
import { Shipment } from './shipments/entities/shipment.entity';
import { ShipmentItems } from './shipments/entities/shipment_items.entity';
import { BullModule } from '@nestjs/bullmq';
import { PackingJob } from './packing/entities/packing_jobs.entity';
import { AlgorithmResult } from './packing/entities/algorithm_result.entity';
import { PlacedItem } from './packing/entities/placed_item.entity';
import { DriversModule } from './drivers/drivers.module';
import { DriverAssignment } from './drivers/entities/driver_assignment.entity';
import { DeliveryJobsModule } from './delivery-jobs/delivery-jobs.module';
import { DeliveryJob } from './delivery-jobs/entities/delivery-job.entity';
import { RoutingModule } from './routing/routing.module';
import { RoutingJob } from './routing/entities/routing-job.entity';
import { RoutingResult } from './routing/entities/routing-result.entity';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: async () => {
        return {
          stores: [new KeyvRedis('redis://redis:6379')],
        };
      },
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('POSTGRES_HOST'),
        port: 5432,
        username: configService.get<string>('POSTGRES_USER'),
        password: configService.get<string>('POSTGRES_PASSWORD'),
        database: configService.get<string>('POSTGRES_DB'),
        entities: [
          User,
          Truck,
          Company,
          Invitation,
          Shipment,
          ShipmentItems,
          PackingJob,
          AlgorithmResult,
          PlacedItem,
          DriverAssignment,
          DeliveryJob,
          RoutingJob,
          RoutingResult,
        ],
        synchronize: true,
      }),
    }),
    BullModule.forRoot({
      connection: {
        host: 'redis',
        port: 6379,
      },
      defaultJobOptions: {
        attempts: 2, // try 2 times if job fails
      },
    }),
    UsersModule,
    AuthModule,
    CommonModule,
    PackingModule,
    TrucksModule,
    CompanyModule,
    ShipmentsModule,
    DriversModule,
    DeliveryJobsModule,
    RoutingModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
