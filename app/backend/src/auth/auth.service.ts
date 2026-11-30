import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { LocalService } from './local.service';
import { JwtService } from '@nestjs/jwt';
import { RegisterDto } from './dto/register.dto';
import * as bcrypt from 'bcrypt';
import { UsersService } from 'src/users/users.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly localService: LocalService,
    private readonly jwtService: JwtService,
    private readonly userService: UsersService,
  ) {}

  async validateLocalUser(email: string, pass: string) {
    const user = await this.localService.validateUser(email, pass);
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return user;
  }

  async login(user: any) {
    const payload = { sub: user.id, email: user.email };
    return {
      accessToken: this.jwtService.sign(payload),
      user: user,
    };
  }

  async register({ username, email, password }: RegisterDto) {
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new BadRequestException('Password must be at most 72 bytes');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await this.userService.createUser({
      username: username.trim(),
      email,
      passwordHash,
      provider: 'local',
      profileCompleted: false,
    });

    const { passwordHash: storedPasswordHash, ...safeUser } = user;
    return this.login(safeUser);
  }
}
