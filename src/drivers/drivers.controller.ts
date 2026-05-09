import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { DriversService } from './drivers.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { AssignDriverDto } from './dtos/assign-driver.dto';
import { UpdateAssignmentStatusDto } from './dtos/updateAssignmentStatus.dto';

@UseGuards(JwtAuthGuard)
@Controller('drivers')
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  @Get('')
  async find(@Req() req) {
    const companyId = req.user.companyId;
    const drivers = await this.driversService.findDrivers(companyId);

    const safe = drivers.map((item) => {
      const { password, hashedRefreshToken, ...rest } = item;
      return rest;
    });

    return {
      data: safe,
    };
  }

  @Get('/available')
  async findAvailableDrivers(@Req() req) {
    const companyId = req.user.companyId;
    const drivers = await this.driversService.findDrivers(companyId);

    const safe = drivers.map((item) => {
      const { password, hashedRefreshToken, ...rest } = item;
      return rest;
    });

    const available_drivers = safe.filter((item) => {
      const activeStatuses = [
        'ASSIGNED',
        'ACKNOWLEDGED',
        'LOADING',
        'IN_TRANSIT',
      ];
      return !item.driverAssignments.some((assignment) => {
        activeStatuses.includes(assignment.status);
      });
    });

    return {
      data: available_drivers,
    };
  }

  @Post('/assign')
  async assignDriver(@Body() assignDriverDto: AssignDriverDto, @Req() req) {
    const assigner_id = req.user.userId;
    const company_id = req.user.companyId;
    const assigned_driver = await this.driversService.assignDriver(
      assignDriverDto,
      assigner_id,
      company_id,
    );

    return {
      message: 'Driver assigned succesfully',
      data: assigned_driver,
    };
  }

  @Get('/mine')
  async getMyAssignments(@Req() req) {
    const driverId = req.user.userId;
    const data = await this.driversService.getMyAssignments(driverId);
    return {
      data,
    };
  }

  @Get('mine/history')
  async getMyHistory(@Req() req) {
    const data = await this.driversService.getMyHistory(req.user.userId);
    return {
      data,
    };
  }

  @Patch('/:id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateAssignmentStatusDto,
    @Req() req,
  ) {
    const data = await this.driversService.updateAssignmentStatus(
      id,
      dto.status,
      req.user.userId,
    );

    return {
      data,
    };
  }

  @Get('/:id')
  async findMyAssignment(@Param('id') id: string, @Req() req) {
    const data = await this.driversService.findMyAssignment(
      id,
      req.user.userId,
    );
    return {
      data,
    };
  }
}
