// shipment_items (updated)
import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Shipment } from './shipment.entity';
import { PlacedItem } from 'src/packing/entities/placed_item.entity';

export enum FragilityLevel {
  NONE = 0, // Rugged, stack freely
  LOW = 1,
  MEDIUM = 2,
  HIGH = 3, // Nothing on top, ever
}

export enum HandlingCategory {
  STANDARD = 'standard',
  FRAGILE = 'fragile',
  HAZARDOUS = 'hazardous',
  PERISHABLE = 'perishable',
}

@Entity('shipment_items')
export class ShipmentItems {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Shipment, (shipment) => shipment, { onDelete: 'CASCADE' })
  shipment: Shipment;

  @Column()
  name: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  length_cm: number;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  width_cm: number;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  height_cm: number;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  weight_kg: number;

  @Column({ type: 'int' })
  quantity: number;

  // --- Load bearing ---
  @Column({ type: 'boolean', default: true })
  is_stackable: boolean;
  // False means nothing can go on top regardless of weight.

  @Column({ type: 'enum', enum: FragilityLevel, default: FragilityLevel.NONE })
  fragility: FragilityLevel;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  max_stack_weight_kg: number | null;
  // Max cumulative weight this item can bear from above.
  // Null means unknown — fall back to a heuristic keyed off fragility.

  @Column()
  color_hex: string;

  @OneToMany(() => PlacedItem, (placedItem) => placedItem.shipment_item, {
    onDelete: 'CASCADE',
  })
  placedItems: PlacedItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
