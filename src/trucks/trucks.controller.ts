import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TrucksService } from './trucks.service';
import { CreateTruckDto } from './dtos/create-truck.dto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { type Request } from 'express';

@Controller('trucks')
@UseGuards(JwtAuthGuard)
export class TrucksController {
  constructor(private trucksService: TrucksService) {}

  @Post()
  create(@Body() createTruckDto: CreateTruckDto, @Req() req) {
    return this.trucksService.create(createTruckDto, req);
  }

  @Get()
  findAll(
    @Query('page') page: number,
    @Query('limit') limit: number,
    @Req() req,
  ) {
    return this.trucksService.findAll(req, page, limit);
  }

  @Get('/stats/daily-active-trucks')
  async getDailyTruckCount() {
    const data = await this.trucksService.getDailyActiveTruckCount();
    return {
      data,
    };
  }

  @Delete(':id')
  delete(@Param('id') id: string, @Req() req: Request) {
    return this.trucksService.delete(id, req);
  }
}
