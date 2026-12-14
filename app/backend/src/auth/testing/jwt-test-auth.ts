import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from '../jwt.strategy';

// Test-only secret: HTTP specs exercise the real JwtAuthGuard without reading any .env.
const TEST_JWT_SECRET = 'test-only-jwt-secret';

export const jwtTestImports = [PassportModule];

export const jwtTestProviders = [
  JwtStrategy,
  { provide: ConfigService, useValue: { get: () => TEST_JWT_SECRET } },
];

export function signTestToken(userId: number): string {
  return new JwtService({ secret: TEST_JWT_SECRET }).sign({
    sub: userId,
    email: `user${userId}@example.com`,
  });
}
