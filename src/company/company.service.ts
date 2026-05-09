import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Company } from './entities/company';
import { Repository } from 'typeorm';
import { UpdateCompanyDto } from './dtos/update-company.dto';

@Injectable()
export class CompanyService {
  constructor(
    @InjectRepository(Company) private companyRepo: Repository<Company>,
  ) {}

  async create(name: string) {
    const company = this.companyRepo.create({
      name,
    });

    await this.companyRepo.save(company);

    return company;
  }

  async update(id: string, dto: UpdateCompanyDto) {
    await this.companyRepo.update({ id }, dto);
    return this.findById(id);
  }

  findById(id: string) {
    return this.companyRepo.findOne({
      where: {
        id,
      },
    });
  }
}
