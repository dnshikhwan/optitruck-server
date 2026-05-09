import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AlgorithmResult } from './algorithm_result.entity';
import { ShipmentItems } from 'src/shipments/entities/shipment_items.entity';

@Entity('placed_items')
export class PlacedItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(
    () => AlgorithmResult,
    (algorithmResult) => algorithmResult.placedItems,
    { onDelete: 'CASCADE' },
  )
  algorithm_result: AlgorithmResult;

  @ManyToOne(
    () => ShipmentItems,
    (shipmentItems) => shipmentItems.placedItems,
    { onDelete: 'CASCADE' },
  )
  shipment_item: ShipmentItems;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  x: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  y: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  z: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  width_cm: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  height_cm: number;

  @Column({ type: 'decimal', precision: 8, scale: 2 })
  length_cm: number;

  @Column({ type: 'int', default: 0 })
  stop_index: number;

  @Column({ type: 'int' })
  sequence: number;
}
