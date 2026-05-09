import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ShipmentsService } from './shipments.service';
import { CreateShipmentDto } from './dtos/create-shipment.dto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { SelectAlgoDto } from './dtos/select-algo.dto';

@UseGuards(JwtAuthGuard)
@Controller('shipments')
export class ShipmentsController {
  constructor(private shipmentsService: ShipmentsService) {}

  @Post()
  create(@Body() createShipmentDto: CreateShipmentDto, @Request() req) {
    return this.shipmentsService.create(createShipmentDto, req);
  }

  @Get()
  async findAll(@Req() req) {
    const shipments = await this.shipmentsService.findAll(req);
    return {
      data: shipments,
    };
  }

  @Get('/suggestions')
  async suggestShipments(@Query('truckId') truckId: string, @Req() req) {
    const companyId = req.user.companyId;
    const suggested = await this.shipmentsService.suggestShipments(
      truckId,
      companyId,
    );
    return {
      data: suggested,
    };
  }

  @Delete(':id')
  delete(@Param('id') id: string) {
    return this.shipmentsService.delete(id);
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    const shipment = await this.shipmentsService.findById(id);
    return {
      data: shipment,
    };
  }
}
