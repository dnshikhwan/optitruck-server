import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AssignmentStatus,
  DriverAssignment,
} from './entities/driver_assignment.entity';
import { Repository } from 'typeorm';
import { Role, User } from 'src/users/entities/user.entity';
import { AssignDriverDto } from './dtos/assign-driver.dto';
import { DeliveryJobStatus } from 'src/delivery-jobs/entities/delivery-job.entity';
import { DeliveryJobsService } from 'src/delivery-jobs/delivery-jobs.service';
import { ShipmentsService } from 'src/shipments/shipments.service';
import { ShipmentStatus } from 'src/shipments/entities/shipment.entity';
import { TrucksService } from 'src/trucks/trucks.service';
import { TruckStatus } from 'src/trucks/entities/truck.entity';

const ALLOWED_TRANSITIONS: Partial<Record<AssignmentStatus, AssignmentStatus>> =
  {
    [AssignmentStatus.ASSIGNED]: AssignmentStatus.ACKNOWLEDGED,
    [AssignmentStatus.ACKNOWLEDGED]: AssignmentStatus.LOADING,
    [AssignmentStatus.LOADING]: AssignmentStatus.IN_TRANSIT,
    [AssignmentStatus.IN_TRANSIT]: AssignmentStatus.DELIVERED,
  };

@Injectable()
export class DriversService {
  constructor(
    @InjectRepository(DriverAssignment)
    private readonly driverAssignmentRepo: Repository<DriverAssignment>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly deliveryJobsService: DeliveryJobsService,
    private readonly shipmentsService: ShipmentsService,
    private readonly trucksService: TrucksService,
  ) {}

  async findDrivers(companyId: string) {
    return this.userRepo.find({
      where: {
        company: {
          id: companyId,
        },
        role: Role.DRIVER,
      },
      relations: {
        driverAssignments: true,
      },
    });
  }

  async assignDriver(
    assignDriverDto: AssignDriverDto,
    assigner_id: string,
    company_id: string,
  ) {
    const { delivery_job_id, driver_id } = assignDriverDto;

    const driverAssignment = this.driverAssignmentRepo.create({
      deliveryJob: {
        id: delivery_job_id,
      },
      driver: {
        id: driver_id,
      },
      assignedBy: {
        id: assigner_id,
      },
      company: {
        id: company_id,
      },
      assigned_at: new Date(),
    });

    await this.driverAssignmentRepo.save(driverAssignment);

    await this.deliveryJobsService.updateStatus(
      delivery_job_id,
      DeliveryJobStatus.ASSIGNED,
    );

    return driverAssignment;
  }

  async getMyAssignments(driverId: string) {
    return this.driverAssignmentRepo.find({
      where: {
        driver: {
          id: driverId,
        },
      },
      relations: {
        deliveryJob: {
          truck: true,
          routingJob: {
            routingResult: true,
          },
        },
        assignedBy: true,
      },
      order: {
        updatedAt: 'DESC',
      },
    });
  }

  async updateAssignmentStatus(
    assignmentId: string,
    newStatus: AssignmentStatus,
    driverId: string,
  ) {
    const assignment = await this.driverAssignmentRepo.findOne({
      where: {
        id: assignmentId,
      },
      relations: {
        driver: true,
        deliveryJob: {
          truck: true,
        },
      },
    });

    if (!assignment) {
      throw new NotFoundException(`Assignment ${assignmentId} not found`);
    }

    if (assignment.driver.id !== driverId) {
      throw new ForbiddenException('You are not assigned to this delivery job');
    }

    const allowedNext = ALLOWED_TRANSITIONS[assignment.status];
    if (!allowedNext) {
      throw new BadRequestException(
        `Assignment is ${assignment.status} — no further transitions are allowed`,
      );
    }
    if (newStatus !== allowedNext) {
      throw new BadRequestException(
        `Cannot transition from ${assignment.status} to ${newStatus}. Next allowed: ${allowedNext}`,
      );
    }

    assignment.status = newStatus;
    if (newStatus === AssignmentStatus.ACKNOWLEDGED) {
      assignment.acknowledged_at = new Date();
    }
    await this.driverAssignmentRepo.save(assignment);

    if (newStatus === AssignmentStatus.LOADING) {
      await this.trucksService.updateStatus(
        assignment.deliveryJob.truck.id,
        TruckStatus.IN_USE,
      );
    }
    if (newStatus === AssignmentStatus.IN_TRANSIT) {
      await this.deliveryJobsService.updateStatus(
        assignment.deliveryJob.id,
        DeliveryJobStatus.IN_TRANSIT,
      );
    }

    if (newStatus === AssignmentStatus.DELIVERED) {
      await this.deliveryJobsService.updateStatus(
        assignment.deliveryJob.id,
        DeliveryJobStatus.DELIVERED,
      );

      await this.trucksService.updateStatus(
        assignment.deliveryJob.truck.id,
        TruckStatus.ACTIVE,
      );

      const jobWithShipments = await this.deliveryJobsService.findById(
        assignment.deliveryJob.id,
      );

      if (jobWithShipments?.shipments.length) {
        const shipmentIds = jobWithShipments.shipments.map((s) => s.id);
        await this.shipmentsService.updateManyStatus(
          shipmentIds,
          ShipmentStatus.DELIVERED,
        );
      }
    }
    return assignment;
  }

  async findMyAssignment(
    assignmentId: string,
    driverId: string,
  ): Promise<DriverAssignment> {
    const assignment = await this.driverAssignmentRepo.findOne({
      where: { id: assignmentId },
      relations: {
        deliveryJob: {
          truck: true,
          routingJob: {
            routingResult: true,
          },
          selectedResult: {
            placedItems: {
              shipment_item: true,
            },
          },
          shipments: {
            shipment_items: true,
          },
        },
        assignedBy: true,
        driver: true,
        company: true,
      },
    });

    if (!assignment) {
      throw new NotFoundException(`Assignment ${assignmentId} not found`);
    }

    // Drivers can only view their own assignments
    if (assignment.driver.id !== driverId) {
      throw new ForbiddenException('You do not have access to this assignment');
    }

    return assignment;
  }

  async getMyHistory(driverId: string): Promise<DriverAssignment[]> {
    return this.driverAssignmentRepo.find({
      where: [
        { driver: { id: driverId }, status: AssignmentStatus.DELIVERED },
        { driver: { id: driverId }, status: AssignmentStatus.CANCELLED },
      ],
      relations: {
        deliveryJob: {
          truck: true,
          routingJob: {
            routingResult: true,
          },
        },
        assignedBy: true,
      },
      order: { updatedAt: 'DESC' },
    });
  }
}
