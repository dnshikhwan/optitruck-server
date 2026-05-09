import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UseGuards,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Truck, TruckStatus } from './entities/truck.entity';
import { DataSource, Repository } from 'typeorm';
import { CreateTruckDto } from './dtos/create-truck.dto';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { type Cache } from 'cache-manager';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Injectable()
export class TrucksService {
  constructor(
    @InjectRepository(Truck) private truckRepo: Repository<Truck>,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async create(createTruckDto: CreateTruckDto, req) {
    const companyId = req.user.companyId;
    const userId = req.user.userId;
    const truck = this.truckRepo.create({
      ...createTruckDto,
      company: {
        id: companyId,
      },
    });

    await this.truckRepo.save(truck);

    await this.cacheManager.del(`trucks:${userId}`);

    return {
      message: 'Truck successfully created',
      data: {
        truck,
      },
    };
  }

  findById(id: string) {
    return this.truckRepo.findOne({
      where: { id },
      relations: { delivery_jobs: true },
    });
  }

  async updateStatus(id: string, status: TruckStatus): Promise<void> {
    await this.truckRepo.update(id, { status });
  }

  async findAll(req, page?: number, limit?: number) {
    const userId = req.user.userId;
    const companyId = req.user.companyId;

    if (page !== undefined && limit !== undefined) {
      if (page < 1 || limit < 1) {
        throw new BadRequestException(
          'Page and limit must be positive numbers',
        );
      }
      const skip = (page - 1) * limit;
      const [trucks, totalItems] = await this.truckRepo.findAndCount({
        take: limit,
        skip: skip,
        order: {
          id: 'ASC',
        },
      });

      return {
        data: trucks,
        pagination: {
          total: totalItems,
          current_page: page,
          total_pages: Math.ceil(totalItems / limit),
          limit: limit,
        },
      };
    }

    const cachedData = await this.cacheManager.get(`trucks:${userId}`);
    if (cachedData) {
      return {
        data: cachedData,
      };
    }

    const trucks = await this.truckRepo.find({
      order: {
        createdAt: 'DESC',
      },
      where: {
        company: {
          id: companyId,
        },
      },
    });

    await this.cacheManager.set(`trucks:${userId}`, trucks);

    return {
      data: trucks,
    };
  }

  async delete(id: string, req) {
    const truck = await this.findById(id);
    const userId = req.user.userId;

    if (!truck) {
      throw new NotFoundException('Truck not found');
    }

    if (truck.delivery_jobs && truck.delivery_jobs.length > 0) {
      throw new ConflictException('Truck has active delivery jobs');
    }

    await this.truckRepo.remove(truck);
    await this.cacheManager.del(`trucks:${userId}`);

    return {
      message: 'Truck successfully deleted',
    };
  }

  async getDailyActiveTruckCount() {
    const rows = await this.dataSource.query<
      {
        day: string;
        count: string;
      }[]
    >(`select TO_CHAR(DATE_TRUNC('day', "createdAt"), 'Mon DD') AS day,
      COUNT(*)::int AS count
    FROM trucks t 
    WHERE t.status = 'active'
    AND "createdAt" >= NOW() - interval '30 days'
    GROUP BY DATE_TRUNC('day', "createdAt")
    ORDER BY DATE_TRUNC('day', "createdAt") ASC`);

    return rows.map((row) => ({
      day: row.day,
      count: row.count,
    }));
  }
}
