import { Module } from '@nestjs/common';
import { ShipmentsController } from './shipments.controller';
import { ShipmentsService } from './shipments.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Shipment } from './entities/shipment.entity';
import { ShipmentItems } from './entities/shipment_items.entity';
import { TrucksModule } from 'src/trucks/trucks.module';

@Module({
  imports: [TypeOrmModule.forFeature([Shipment, ShipmentItems]), TrucksModule],
  controllers: [ShipmentsController],
  providers: [ShipmentsService],
  exports: [ShipmentsService],
})
export class ShipmentsModule {}
