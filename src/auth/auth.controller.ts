import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Get,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { CreateUserDto } from 'src/users/dtos/create-user.dto';
import { LoginUserDto } from './dtos/login-user.dto';
import { type Request, type Response } from 'express';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { InvitationsService } from './invitations.service';
import { CreateDriverDto } from 'src/users/dtos/create-driver.dto';

@Controller('auth')
@UseInterceptors(ClassSerializerInterceptor)
export class AuthController {
  constructor(
    private authService: AuthService,
    private invitationsService: InvitationsService,
  ) {}

  // auth flow
  @Post('/signup')
  signUp(@Body() createUserDto: CreateUserDto) {
    return this.authService.signUp(createUserDto);
  }

  @Post('/login')
  login(
    @Body() loginUserDto: LoginUserDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.login(loginUserDto, res);
  }

  @Post('/logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const incomingRefreshToken = req.cookies['refresh_token'];

    if (incomingRefreshToken) {
      try {
        const payload: any = this.authService.decodeToken(incomingRefreshToken);
        await this.authService.logout(payload.userId);
      } catch {}
    }

    res.clearCookie('refresh_token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api/v1/auth',
    });

    return { message: 'Logged out successfully' };
  }

  @Post('/refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const incomingRefreshToken = req.cookies['refresh_token'];

    if (!incomingRefreshToken) {
      throw new UnauthorizedException('No refresh token');
    }

    const {
      access_token,
      refresh_token: newRefreshToken,
      user,
    } = await this.authService.refresh(incomingRefreshToken);

    res.cookie('refresh_token', newRefreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });

    const { password, hashedRefreshToken, ...safeUser } = user;

    return {
      data: {
        access_token,
        user: safeUser,
      },
    };
  }

  @Get('/validate')
  @UseGuards(JwtAuthGuard)
  validate(@Req() req) {
    return {
      data: req.user,
    };
  }

  @Post('/signup/driver')
  driverSignUp(@Body() createDriverDto: CreateDriverDto) {
    return this.authService.driverSignUp(createDriverDto);
  }

  // invite

  @UseGuards(JwtAuthGuard)
  @Post('/invite')
  inviteDriver(@Req() req) {
    return this.invitationsService.inviteDriver(req);
  }

  @Get('/validate/invite')
  validateInviteToken(
    @Query('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.invitationsService.validateInviteToken(token, res);
  }
}
