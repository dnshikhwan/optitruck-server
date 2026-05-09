import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { PackingService } from './packing.service';
import { ShipmentsService } from 'src/shipments/shipments.service';
import { PackingJobStatus } from './entities/packing_jobs.entity';
import { NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Algorithm,
  AlgorithmResult,
  AlgorithmStatus,
} from './entities/algorithm_result.entity';
import { Repository } from 'typeorm';
import { PlacedItem } from './entities/placed_item.entity';
import { ShipmentStatus } from 'src/shipments/entities/shipment.entity';
import { DeliveryJobStatus } from 'src/delivery-jobs/entities/delivery-job.entity';
import { DeliveryJobsService } from 'src/delivery-jobs/delivery-jobs.service';
import { DeliveryJobGateway } from 'src/delivery-jobs/gateways/delivery-job.gateway';
import { runAlgorithmInThread } from './workers/run-algorithm';
import { RouteStop } from 'src/routing/entities/routing-result.entity';
import { validateLifo } from './validators/lifo.validator';
import { validateSupport } from './validators/support.validator';
import { validateFragility } from './validators/fragility.validator';
import { validateCog } from './validators/cog.validator';
import { PlacedItemForValidation } from './validators/types';

export interface PackingJobPayload {
  packingJobId: string;
  stopSequence: RouteStop[];
}

@Processor('packing', {
  concurrency: 5,
  lockDuration: 300000,
  stalledInterval: 30000,
})
export class PackingProcessor extends WorkerHost {
  constructor(
    private readonly packingService: PackingService,
    @InjectRepository(AlgorithmResult)
    private algorithmResultRepo: Repository<AlgorithmResult>,
    @InjectRepository(PlacedItem)
    private placedItemRepo: Repository<PlacedItem>,
    private readonly deliveryJobsService: DeliveryJobsService,
    private readonly shipmentsService: ShipmentsService,
    private readonly deliveryJobGateway: DeliveryJobGateway,
  ) {
    super();
  }

  async process(job: Job<PackingJobPayload>) {
    const { packingJobId, stopSequence } = job.data;

    const packingJob = await this.packingService.findById(packingJobId);
    if (!packingJob) throw new NotFoundException('Packing job not found');
    if (!packingJob.deliveryJob.truck)
      throw new NotFoundException('No truck assigned to packing job');

    await this.packingService.updateStatus(
      packingJobId,
      PackingJobStatus.RUNNING,
    );

    const stopIndexMap = new Map<string, number>();
    stopSequence.forEach((stop, index) => {
      stopIndexMap.set(stop.shipmentId, index);
    });

    const totalStops = stopSequence.length;

    const expandedItems = packingJob.deliveryJob.shipments.flatMap((shipment) =>
      shipment.shipment_items.flatMap((item) =>
        Array.from({ length: item.quantity }, (_, i) => ({
          ...item,
          shipmentItemId: item.id,
          instanceIndex: i,
          shipmentId: shipment.id,
          stopIndex: stopIndexMap.get(shipment.id) ?? totalStops,
          totalStops,
        })),
      ),
    );

    const algorithms = [
      'greedy_search',
      'h1',
      'bottom_left_fill',
      'extreme_point',
      'grasp_vnd',
    ];

    const truck = packingJob.deliveryJob.truck;

    // All five algorithms receive the same expandedItems array with stopIndex
    // and totalStops attached. Each algorithm is responsible for deciding how
    // much weight to give to LIFO ordering in its own placement logic.

    const algorithmRuns = await Promise.all(
      algorithms.map(async (algorithm) => {
        try {
          const { result, execution_time_ms } = await runAlgorithmInThread(
            algorithm,
            expandedItems,
            truck,
            stopSequence,
          );

          return {
            algorithm,
            success: true as const,
            result,
            execution_time_ms,
          };
        } catch (err) {
          console.error(`Algorithm ${algorithm} failed:`, err);
          return { algorithm, success: false as const, error: err as Error };
        }
      }),
    );

    // Now process each run exactly once. Successful runs get validated and save
    // both algorithm_result and placed_items. Failed runs get a single FAILED row.
    for (const run of algorithmRuns) {
      if (!run.success) {
        await this.algorithmResultRepo.save({
          packingJob: { id: packingJobId },
          algorithm: run.algorithm as Algorithm,
          status: AlgorithmStatus.FAILED,
          items_total: expandedItems.length,
        });
        continue;
      }

      const { result, execution_time_ms, algorithm } = run;

      const validationInput: PlacedItemForValidation[] = result.placedItems.map(
        (box: any) => ({
          id: `${box.item.shipmentItemId}-${box.item.instanceIndex}`,
          x: box.x_coordinate,
          y: box.y_coordinate,
          z: box.z_coordinate,
          width_cm: box.width_cm,
          height_cm: box.height_cm,
          length_cm: box.length_cm,
          weight_kg: Number(box.item.weight_kg),
          stop_index: box.item.stopIndex,
          is_stackable: box.item.is_stackable,
          fragility: box.item.fragility,
          max_stack_weight_kg: box.item.max_stack_weight_kg
            ? Number(box.item.max_stack_weight_kg)
            : null,
        }),
      );

      const lifo = validateLifo(validationInput, truck.door_side);
      const support = validateSupport(validationInput);
      const fragility = validateFragility(validationInput);
      const cog = validateCog(
        validationInput,
        Number(truck.length_cm),
        Number(truck.cog_min_ratio),
        Number(truck.cog_max_ratio),
      );
      const totalPlacedWeight = validationInput.reduce(
        (sum, item) => sum + item.weight_kg,
        0,
      );
      const weight_utilization =
        totalPlacedWeight / Number(truck.max_weight_kg);

      const algorithmResult = this.algorithmResultRepo.create({
        packingJob: { id: packingJobId },
        algorithm: algorithm as Algorithm,
        status: AlgorithmStatus.RUNNING,
        weight_utilization,
        execution_time_ms,
        volume_utilization: result.usedVolumePercent,
        items_packed: result.placedItems.length,
        items_total: expandedItems.length,
        unpacked_item_ids: result.unplacedItems.map(
          (item: any) => item.item.shipmentItemId,
        ),
        lifo_ok: lifo.ok,
        lifo_violations: lifo.violations,
        support_ok: support.ok,
        avg_support_ratio: support.avgSupportRatio,
        fragility_ok: fragility.ok,
        fragility_violations: fragility.violations,
        cog_ok: cog.ok,
        cog_ratio: cog.cogRatio,
      });

      await this.algorithmResultRepo.save(algorithmResult);

      const placedItems = result.placedItems.map((box: any, index: number) => ({
        algorithm_result: { id: algorithmResult.id },
        shipment_item: { id: box.item.shipmentItemId },
        x: box.x_coordinate,
        y: box.y_coordinate,
        z: box.z_coordinate,
        width_cm: box.width_cm,
        height_cm: box.height_cm,
        length_cm: box.length_cm,
        sequence: index,
        stop_index: box.item.stopIndex,
      }));

      await this.placedItemRepo.save(placedItems);
    }
  }

  @OnWorkerEvent('completed')
  async onCompleted(job: Job<PackingJobPayload>) {
    const { packingJobId } = job.data;

    const packingJob = await this.packingService.findById(packingJobId);
    if (!packingJob) throw new NotFoundException('Packing Job not found');

    const deliveryJobId = packingJob.deliveryJob.id;
    const shipmentIds = packingJob.deliveryJob.shipments.map((s) => s.id);

    await Promise.all([
      this.packingService.updateStatus(
        packingJobId,
        PackingJobStatus.COMPLETED,
      ),
      this.algorithmResultRepo.update(
        { packingJob: { id: packingJobId } },
        { status: AlgorithmStatus.COMPLETED },
      ),
      this.deliveryJobsService.updateStatus(
        deliveryJobId,
        DeliveryJobStatus.READY,
      ),
      this.shipmentsService.updateManyStatus(shipmentIds, ShipmentStatus.READY),
    ]);

    // auto selects result
    await this.autoSelectBestResult(packingJobId, deliveryJobId);

    this.deliveryJobGateway.emitStatusUpdate(deliveryJobId, {
      jobId: deliveryJobId,
      status: DeliveryJobStatus.READY,
    });
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error) {
    console.error(`Job ${job.id} failed with error:`, error.message);
  }

  private async autoSelectBestResult(
    packingJobId: string,
    deliveryJobId: string,
  ): Promise<void> {
    const results = await this.algorithmResultRepo.find({
      where: {
        packingJob: { id: packingJobId },
        status: AlgorithmStatus.COMPLETED,
      },
    });

    if (!results.length) return;

    const countValidatorsPassed = (r: AlgorithmResult): number =>
      [r.lifo_ok, r.support_ok, r.fragility_ok, r.cog_ok].filter(Boolean)
        .length;

    const best = results.sort((a, b) => {
      // 1. Most items packed
      const itemsDiff = Number(b.items_packed) - Number(a.items_packed);
      if (itemsDiff !== 0) return itemsDiff;

      // 2. Highest validators passed
      const validatorsDiff =
        countValidatorsPassed(b) - countValidatorsPassed(a);
      if (validatorsDiff !== 0) return validatorsDiff;

      // 3. Highest volume utilization
      return Number(b.volume_utilization) - Number(a.volume_utilization);
    })[0];

    await this.deliveryJobsService.selectResult(deliveryJobId, {
      algorithm_result_id: best.id,
    });
  }
}
