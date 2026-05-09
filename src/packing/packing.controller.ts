import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { PackingService } from './packing.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { Algorithm } from './entities/algorithm_result.entity';

@UseGuards(JwtAuthGuard)
@Controller('packing')
export class PackingController {
  constructor(private readonly packingService: PackingService) {}

  @Get('/efficiency-stats')
  async getAverageEfficiency(@Req() req) {
    const result = await this.packingService.getAveragePackingEfficiency(
      req.user.companyId,
    );
    return {
      data: {
        result,
      },
    };
  }

  @Get('/result/:jobId')
  async getAlgoResultByJobId(@Param('jobId') jobId: string) {
    const data = await this.packingService.getAlgoResultByJobId(jobId);

    return {
      data,
    };
  }

  @Get(':packingJobId/result')
  async findResult(
    @Param('packingJobId') packingJobId: string,
    @Query('algorithm') algorithm: Algorithm,
  ) {
    const data = await this.packingService.findResultByAlgorithmName(
      packingJobId,
      algorithm,
    );

    return {
      data,
    };
  }
}
