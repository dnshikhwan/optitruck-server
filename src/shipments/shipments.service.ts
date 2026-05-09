import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Shipment, ShipmentStatus } from './entities/shipment.entity';
import { In, IsNull, Repository } from 'typeorm';
import { ShipmentItems } from './entities/shipment_items.entity';
import { CreateShipmentDto } from './dtos/create-shipment.dto';
import { TrucksService } from 'src/trucks/trucks.service';

@Injectable()
export class ShipmentsService {
  constructor(
    @InjectRepository(Shipment) private shipmentRepo: Repository<Shipment>,
    @InjectRepository(ShipmentItems)
    private shipmentItemRepo: Repository<ShipmentItems>,
    private trucksService: TrucksService,
  ) {}

  findById(id: string) {
    return this.shipmentRepo.findOne({
      where: {
        id,
      },
      relations: {
        shipment_items: true,
        deliveryJob: true,
      },
    });
  }

  findAll(req) {
    const userId = req.user.userId;

    return this.shipmentRepo.find({
      where: {
        created_by: {
          id: userId,
        },
      },
      relations: {
        shipment_items: true,
      },
      order: {
        createdAt: 'DESC',
      },
    });
  }

  async create(createShipmentDto: CreateShipmentDto, req) {
    const {
      status,
      notes,
      scheduled_at,
      shipping_items,
      drop_point,
      lat,
      lng,
      customerName,
      customerPhone,
      name,
    } = createShipmentDto;
    const userId = req.user.userId;
    const companyId = req.user.companyId;

    const shipment = this.shipmentRepo.create({
      company: { id: companyId },
      created_by: { id: userId },
      status,
      name,
      notes,
      scheduled_at,
      drop_point,
      lat,
      lng,
      customerName,
      customerPhone,
    });

    await this.shipmentRepo.save(shipment);

    // Spread the whole item so new fields (this_side_up, fragility, etc.)
    // flow through automatically. The DTO already validated their shape,
    // so anything here is safe to persist.
    const items = shipping_items.map((item) => ({
      ...item,
      shipment: { id: shipment.id },
    }));

    await this.shipmentItemRepo.save(items);

    return {
      message: 'Shipment successfully created',
      data: { shipment },
    };
  }

  updateStatus(id: string, status: ShipmentStatus) {
    return this.shipmentRepo.update(id, {
      status,
    });
  }

  updateManyStatus(ids: string[], status: ShipmentStatus) {
    return this.shipmentRepo.update({ id: In(ids) }, { status });
  }

  delete(id: string) {
    return this.shipmentRepo.delete(id);
  }

  async assignShipmentsToDeliveryJob(
    shipment_ids: string[],
    deliveryJobId: string,
  ) {
    await this.shipmentRepo.update(
      {
        id: In(shipment_ids),
      },
      {
        deliveryJob: {
          id: deliveryJobId,
        },
      },
    );
  }

  async suggestShipments(truckId: string, companyId: string) {
    const truck = await this.trucksService.findById(truckId);
    if (!truck) throw new NotFoundException('Truck not found');
    const truckVolume =
      (truck.length_cm * truck.width_cm * truck.height_cm) / 1_000_000;

    const SAFETY_FACTOR = 0.8;
    const effectiveVolume = truckVolume * SAFETY_FACTOR;
    const effectiveMaxWeight = Number(truck.max_weight_kg) * SAFETY_FACTOR;

    // find all available shipments
    const candidates = await this.shipmentRepo.find({
      where: {
        company: {
          id: companyId,
        },
        status: ShipmentStatus.PENDING,
        deliveryJob: IsNull(),
      },
      relations: { shipment_items: true },
    });

    // filter shipments that dont fit the selected truck
    const enriched = candidates
      .map((s) => {
        const totalItemVolume = s.shipment_items.reduce(
          (sum, i) =>
            sum +
            (i.length_cm * i.width_cm * i.height_cm * i.quantity) / 1_000_000,
          0,
        );

        const totalItemWeight = s.shipment_items.reduce(
          (sum, i) => sum + Number(i.weight_kg) * i.quantity,
          0,
        );

        return {
          shipment: s,
          totalItemVolume,
          totalItemWeight,
        };
      })
      .filter(
        (e) =>
          e.totalItemVolume <= effectiveVolume &&
          e.totalItemWeight <= effectiveMaxWeight,
      );

    const now = Date.now();
    const scored = enriched.map((e) => {
      const daysUntil = Math.max(
        (new Date(e.shipment.scheduled_at).getTime() - now) /
          (1000 * 60 * 60 * 24),
        0.5, // floor to avoid divide-by-zero / infinity
      );
      const urgency = 1 / daysUntil;

      // Limiting-axis fit: how much of the tighter constraint this shipment uses
      const volRatio = e.totalItemVolume / effectiveVolume;
      const wtRatio = e.totalItemWeight / effectiveMaxWeight;
      const fitEfficiency = Math.max(volRatio, wtRatio);

      // Tunable weights — start with these, adjust based on feel
      const score = urgency * 0.6 + fitEfficiency * 0.4;
      return { ...e, score };
    });

    scored.sort((a, b) => b.score - a.score);

    // Greedy fill
    const selected: Shipment[] = [];
    let usedVolume = 0;
    let usedWeight = 0;

    for (const e of scored) {
      if (
        usedVolume + e.totalItemVolume <= effectiveVolume &&
        usedWeight + e.totalItemWeight <= effectiveMaxWeight
      ) {
        selected.push(e.shipment);
        usedVolume += e.totalItemVolume;
        usedWeight += e.totalItemWeight;
      }
    }

    return selected;
  }
}
