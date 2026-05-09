import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Role, User } from './entities/user.entity';
import { Repository } from 'typeorm';
import { CreateUserDto } from './dtos/create-user.dto';
import { Request } from 'express';
import { JWTPayload } from 'src/auth/strategies/jwt.strategy';
import { UpdateUserDto } from './dtos/update-user.dto';
import bcrypt from 'bcrypt';
import { Company } from 'src/company/entities/company';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private userRepo: Repository<User>) {}

  findById(id: string) {
    return this.userRepo.findOne({
      where: {
        id,
      },
      relations: {
        company: true,
      },
    });
  }

  findByEmail(email: string) {
    return this.userRepo.findOne({
      where: {
        email,
      },
      relations: {
        company: true,
      },
    });
  }

  async create(createUserDto: CreateUserDto, role?: Role) {
    const { email, password, company, first_name, last_name } = createUserDto;
    const existing = await this.findByEmail(email);
    if (existing) throw new UnauthorizedException('Invalid email or password');

    const user = this.userRepo.create({
      first_name,
      last_name,
      email,
      password,
      company: {
        id: company,
      },
      role,
    });

    await this.userRepo.save(user);
    return user;
  }

  async findAll(req: Request, role?: 'driver') {
    const user = req.user as JWTPayload;
    const company_id = user.companyId;

    if (role && role === 'driver') {
      const drivers = await this.userRepo.find({
        where: {
          role: Role.DRIVER,
          company: {
            id: company_id,
          },
        },
      });

      return {
        message: 'Success',
        data: drivers,
      };
    }

    const users = await this.userRepo.find({
      where: {
        company: {
          id: company_id,
        },
      },
    });

    return {
      message: 'Success',
      data: {
        users,
      },
    };
  }

  async update(id: string, updateUserDto: UpdateUserDto) {
    const updateData: Partial<User> = {};

    if (updateUserDto.first_name !== undefined) {
      updateData.first_name = updateUserDto.first_name;
    }

    if (updateUserDto.last_name !== undefined) {
      updateData.last_name = updateUserDto.last_name;
    }

    if (updateUserDto.email !== undefined) {
      updateData.email = updateUserDto.email;
    }

    if (updateUserDto.company !== undefined) {
      updateData.company = { id: updateUserDto.company } as Company;
    }

    if (updateUserDto.password !== undefined) {
      updateData.password = await bcrypt.hash(updateUserDto.password, 10);
    }

    await this.userRepo.update({ id }, updateData);
  }

  async updateRefreshToken(id: string, hashedRefreshToken: string | null) {
    await this.userRepo.update({ id }, { hashedRefreshToken });
  }
}
