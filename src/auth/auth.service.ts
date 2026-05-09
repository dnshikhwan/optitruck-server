import { Injectable, UnauthorizedException } from '@nestjs/common';
import { CreateUserDto } from 'src/users/dtos/create-user.dto';
import { UsersService } from 'src/users/users.service';
import * as bcrypt from 'bcrypt';
import { LoginUserDto } from './dtos/login-user.dto';
import { JWTPayload } from './strategies/jwt.strategy';
import { Response } from 'express';
import { JwtService } from '@nestjs/jwt';
import { CompanyService } from 'src/company/company.service';
import { CreateDriverDto } from 'src/users/dtos/create-driver.dto';
import { Role, User } from 'src/users/entities/user.entity';

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private companyService: CompanyService,
  ) {}

  async signUp(createUserDto: CreateUserDto) {
    const { email, password, company, first_name, last_name } = createUserDto;

    const hash = await this.hash(password);

    const new_company = await this.companyService.create(company);

    const user = await this.usersService.create({
      email,
      password: hash,
      company: new_company.id,
      first_name,
      last_name,
    });

    return {
      message: 'User successfully signed up',
      data: user,
    };
  }

  async driverSignUp(createDriverDto: CreateDriverDto) {
    const { first_name, last_name, email, company_id, password } =
      createDriverDto;

    const hash = await this.hash(password);

    const driver = await this.usersService.create(
      {
        email,
        password: hash,
        company: company_id,
        first_name,
        last_name,
      },
      Role.DRIVER,
    );

    return {
      message: 'Driver succesfully signed up',
      data: driver,
    };
  }

  async login(loginUserDto: LoginUserDto, res: Response) {
    const { email, password } = loginUserDto;

    const user = await this.usersService.findByEmail(email);
    if (!user) throw new UnauthorizedException('Invalid email or password');

    const isMatch = await this.verifyPassword(user.password, password);
    if (!isMatch) throw new UnauthorizedException('Invalid email or password');

    const { access_token, refresh_token } = this.generateTokens(user);

    res.cookie('refresh_token', refresh_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      path: '/',
    });
    res.status(200);

    const hashedRefreshToken = await this.hash(refresh_token);

    await this.usersService.updateRefreshToken(user.id, hashedRefreshToken);

    const {
      password: _password,
      hashedRefreshToken: _hashedRefreshToken,
      ...safeUser
    } = user;

    return {
      message: 'User successfully logged in',
      data: {
        user: safeUser,
        access_token,
      },
    };
  }

  async logout(userId: string) {
    const user = await this.usersService.findById(userId);

    if (user) {
      await this.usersService.updateRefreshToken(user.id, null);
    }
  }

  async refresh(refresh_token: string) {
    // verify token
    let payload: any;
    try {
      payload = this.jwtService.verify(refresh_token, {
        secret: process.env.JWT_REFRESH_SECRET,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // find user with the token
    const user = await this.usersService.findById(payload.userId);

    if (!user || !user.hashedRefreshToken) {
      throw new UnauthorizedException('User not found or already logged out');
    }

    // compare incoming token with what in db
    const isValid = await bcrypt.compare(
      refresh_token,
      user.hashedRefreshToken,
    );

    if (!isValid) {
      await this.usersService.updateRefreshToken(user.id, null);
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    // replace old hash with new hash in db
    const { access_token, refresh_token: newRefreshToken } =
      this.generateTokens(user);
    const hashed_new_refresh_token = await this.hash(newRefreshToken);
    await this.usersService.updateRefreshToken(
      user.id,
      hashed_new_refresh_token,
    );

    return { access_token, refresh_token: newRefreshToken, user };
  }

  private verifyPassword(hash: string, password: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  private async hash(password: string) {
    const saltOrRounds = 10;
    const hash = await bcrypt.hash(password, saltOrRounds);

    return hash;
  }

  decodeToken(token: string) {
    return this.jwtService.decode(token);
  }

  private generateTokens(user: User) {
    const payload: JWTPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      companyId: user.company.id,
    };

    const access_token = this.jwtService.sign(payload, {
      secret: process.env.JWT_SECRET,
      expiresIn: '15m',
    });

    const refresh_token = this.jwtService.sign(payload, {
      expiresIn: '7d',
      secret: process.env.JWT_REFRESH_SECRET,
    });

    return { access_token, refresh_token };
  }
}
