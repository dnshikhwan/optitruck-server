import {
  Controller,
  Get,
  Post,
  Param,
  Request,
  UseGuards,
} from '@nestjs/common';
import { RoutingService } from './routing.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('routing')
export class RoutingController {
  constructor(private readonly routingService: RoutingService) {}

  @Get('delivery-job/:deliveryJobId')
  async getByDeliveryJob(@Param('deliveryJobId') deliveryJobId: string) {
    const result = await this.routingService.getResult(deliveryJobId);
    return {
      data: result,
    };
  }

  @Post('delivery-job/:deliveryJobId/retrigger')
  async retrigger(
    @Param('deliveryJobId') deliveryJobId: string,
    @Request() req,
  ) {
    const userId = req.user.userId;
    const companyId = req.user.companyId;
    return this.routingService.retrigger(deliveryJobId, userId, companyId);
  }
}
