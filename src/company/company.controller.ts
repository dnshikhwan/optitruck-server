import {
  Body,
  Controller,
  Get,
  Patch,
  Request,
  UseGuards,
} from '@nestjs/common';
import { CompanyService } from './company.service';
import { UpdateCompanyDto } from './dtos/update-company.dto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('companies')
export class CompanyController {
  constructor(private readonly companiesService: CompanyService) {}
  @Get('me')
  async getMyCompany(@Request() req) {
    const companyId = req.user.companyId;
    const company = await this.companiesService.findById(companyId);
    return {
      data: company,
    };
  }

  @Patch('me')
  async updateMyCompany(@Request() req, @Body() dto: UpdateCompanyDto) {
    const companyId = req.user.companyId;
    const updated = await this.companiesService.update(companyId, dto);
    return {
      data: updated,
    };
  }
}
