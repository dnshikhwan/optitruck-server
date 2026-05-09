import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { DeliveryJobsService } from './delivery-jobs.service';
import { CreateDeliveryJobDto } from './dtos/create-delivery-job.dto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { SelectResultDto } from './dtos/select-result.dto';

@UseGuards(JwtAuthGuard)
@Controller('delivery-jobs')
export class DeliveryJobsController {
  constructor(private readonly deliveryJobsService: DeliveryJobsService) {}

  @Post()
  async create(@Body() createDeliveryJobDto: CreateDeliveryJobDto, @Req() req) {
    const deliveryJob = await this.deliveryJobsService.create(
      createDeliveryJobDto,
      req,
    );
    return {
      message: 'Delivery Job Created',
      data: {
        deliveryJob,
      },
    };
  }

  @Get()
  async find() {
    const deliveryJobs = await this.deliveryJobsService.find();
    return {
      data: deliveryJobs,
    };
  }

  @Get('/stats/daily-delivery-jobs')
  async getDailyDeliveryJobsCount() {
    const data = await this.deliveryJobsService.getDailyDeliveryJobsCount();
    return {
      data,
    };
  }

  @Patch(':id/select-result')
  async selectResult(@Param('id') id: string, @Body() dto: SelectResultDto) {
    const deliveryJob = await this.deliveryJobsService.selectResult(id, dto);
    return {
      message: 'Algorithm result selected',
      data: deliveryJob,
    };
  }

  @Delete(':id')
  async delete(@Param('id') id: string) {
    return this.deliveryJobsService.delete(id);
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    const deliveryJob = await this.deliveryJobsService.findById(id);
    return {
      data: deliveryJob,
    };
  }
}
