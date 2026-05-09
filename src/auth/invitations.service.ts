import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Invitation } from './entities/invitation';
import { Repository } from 'typeorm';
import { Request, Response } from 'express';
import { JWTPayload } from './strategies/jwt.strategy';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

@Injectable()
export class InvitationsService {
  constructor(
    @InjectRepository(Invitation)
    private invitationRepo: Repository<Invitation>,
    private authService: AuthService,
    private jwtService: JwtService,
  ) {}

  async findById(id: string) {
    return this.invitationRepo.findBy({ id });
  }

  async delete(id: string) {
    const invitation = await this.findById(id);
    if (!invitation) {
      return new NotFoundException();
    }

    await this.invitationRepo.delete(invitation);

    return {
      message: 'Invitation succesfully deleted',
    };
  }

  async inviteDriver(req: Request) {
    const user = req.user as JWTPayload;

    // delete any current invitation links the company have
    const company_invitations = await this.invitationRepo.findBy({
      company: {
        id: user.companyId,
      },
    });

    await this.invitationRepo.remove(company_invitations);

    const payload = {
      companyId: user.companyId,
    };

    const token = this.jwtService.sign(payload);
    const hashed_token = await bcrypt.hash(token, 10);

    const invite = this.invitationRepo.create({
      company: {
        id: user.companyId,
      },
      token: hashed_token,
      expires_at: new Date(Date.now() + 15 * 60 * 1000),
    });

    await this.invitationRepo.save(invite);

    const url = `https://optitruck.danishikhwan.dev/auth/driver/invite/${token}`;

    return {
      message: 'Invitation created succesfully',
      data: url,
    };
  }

  // TODO: validate token and create driver, delete in db
  async validateInviteToken(token: string, res: Response) {
    try {
      const verify = this.jwtService.verify(token);

      const invitation = await this.invitationRepo.findOne({
        where: {
          company: {
            id: verify.companyId,
          },
        },
        relations: {
          company: true,
        },
      });

      return {
        message: 'Success',
        data: invitation,
      };
    } catch (error) {
      res.status(498);
      return {
        message: 'Expired URL',
      };
    }
  }
}
