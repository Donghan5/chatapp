import { Controller, UseGuards, Post, Request, Get, Body, ValidationPipe } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthGuard } from '@nestjs/passport';
import { RegisterDto } from './dto/register.dto';
import { UsersService } from '../users/users.service';

@Controller('auth')
export class AuthController {
	constructor(
		private authService: AuthService,
		private usersService: UsersService,
	) {}

	@UseGuards(AuthGuard('local'))
	@Post('login')
	async login(@Request() req) {
		return this.authService.login(req.user);
	}

	@UseGuards(AuthGuard('jwt'))
	@Get('me')
	// Loaded from the database so the session restores the full profile, and a token
	// that outlived its account is rejected instead of restoring a ghost session.
	getProfile(@Request() req) {
		return this.usersService.getMyProfile(req.user.id);
	}

	@Post('register')
	async register(@Body(new ValidationPipe({ whitelist: true, transform: true })) registerDto: RegisterDto) {
		return this.authService.register(registerDto);
	}
}
