import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { PackingJob, PackingJobStatus } from './entities/packing_jobs.entity';
import { DataSource, Repository } from 'typeorm';
import { Algorithm, AlgorithmResult } from './entities/algorithm_result.entity';

@Injectable()
export class PackingService {
  constructor(
    @InjectRepository(PackingJob)
    private packingJobRepo: Repository<PackingJob>,
    @InjectRepository(AlgorithmResult)
    private algorithmResultRepo: Repository<AlgorithmResult>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async findById(id: string) {
    return this.packingJobRepo.findOne({
      where: {
        id,
      },
      relations: {
        deliveryJob: {
          truck: true,
          shipments: { shipment_items: true },
          created_by: true,
        },
        algorithmResults: true,
      },
    });
  }

  async updateStatus(packingJobId: string, status: PackingJobStatus) {
    await this.packingJobRepo.update(
      {
        id: packingJobId,
      },
      {
        status,
      },
    );
  }

  getPackingJobByDeliveryJobId(delivery_job_id: string) {
    return this.packingJobRepo.findOne({
      where: {
        deliveryJob: {
          id: delivery_job_id,
        },
      },
      relations: { algorithmResults: true },
      order: {
        createdAt: 'DESC',
      },
    });
  }

  getAlgoResultByJobId(packingJobId: string) {
    return this.algorithmResultRepo.find({
      where: {
        packingJob: {
          id: packingJobId,
        },
      },
      order: {
        createdAt: 'DESC',
      },
    });
  }

  async findResultByAlgorithmName(packingJobId: string, algo_name: Algorithm) {
    return await this.algorithmResultRepo.findOne({
      where: {
        packingJob: {
          id: packingJobId,
        },
        algorithm: algo_name,
      },
      relations: {
        placedItems: {
          shipment_item: {
            shipment: true,
          },
        },
      },
      order: {
        createdAt: 'DESC',
        placedItems: {
          sequence: 'ASC',
          stop_index: 'DESC',
        },
      },
    });
  }

  async getAveragePackingEfficiency(companyId: string) {
    const result = await this.dataSource.query(
      `SELECT AVG(best_utilization)
     FROM (
       SELECT MAX(ar.volume_utilization::numeric) AS best_utilization
       FROM algorithm_results ar
       INNER JOIN packing_jobs pj ON pj.id = ar."packingJobId"
       WHERE ar.status = 'completed'
         AND pj."companyId" = $1
       GROUP BY ar."packingJobId"
     ) AS best_per_job`,
      [companyId],
    );
    return parseFloat(result[0].avg || 0).toFixed(2);
  }
}
