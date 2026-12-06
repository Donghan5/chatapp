import { Controller, UseGuards, Post, Request, Get, Body, ValidationPipe } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthGuard } from '@nestjs/passport';
import { RegisterDto } from './dto/register.dto';

@Controller('auth')
export class AuthController {
	constructor(private authService: AuthService) {}

	@UseGuards(AuthGuard('local'))
	@Post('login')
	async login(@Request() req) {
		return this.authService.login(req.user);
	}

	@UseGuards(AuthGuard('jwt'))
	@Get('me')
	getProfile(@Request() req) {
		return req.user;
	}

	@Post('register')
	async register(@Body(new ValidationPipe({ whitelist: true, transform: true })) registerDto: RegisterDto) {
		return this.authService.register(registerDto);
	}
}
