import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { LocalService } from './local.service';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import * as bcrypt from 'bcrypt';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';

describe('AuthService', () => {
  let service: AuthService;

  const mockLocalService = {
    validateUser: jest.fn(),
  };

  const mockJwtService = {
    sign: jest.fn(),
  };

  const mockUsersService = {
    createUser: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: LocalService, useValue: mockLocalService },
        { provide: JwtService, useValue: mockJwtService },
        { provide: UsersService, useValue: mockUsersService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ============================================
  // validateLocalUser
  // ============================================
  describe('validateLocalUser', () => {
    it('should return user when credentials are valid', async () => {
      const mockUser = { id: 1, email: 'test@example.com' };
      mockLocalService.validateUser.mockResolvedValue(mockUser);

      const result = await service.validateLocalUser('test@example.com', 'password');

      expect(result).toEqual(mockUser);
    });

    it('should throw UnauthorizedException when credentials are invalid', async () => {
      mockLocalService.validateUser.mockResolvedValue(null);

      await expect(
        service.validateLocalUser('test@example.com', 'wrongpassword'),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  // ============================================
  // login
  // ============================================
  describe('login', () => {
    it('should return accessToken and user', async () => {
      const mockUser = { id: 1, email: 'test@example.com' };
      mockJwtService.sign.mockReturnValue('jwt-token');

      const result = await service.login(mockUser);

      expect(mockJwtService.sign).toHaveBeenCalledWith({
        sub: 1,
        email: 'test@example.com',
      });
      expect(result).toEqual({
        accessToken: 'jwt-token',
        user: mockUser,
      });
    });
  });

  describe('register', () => {
    const credentials = {
      username: 'testuser',
      email: 'test@example.com',
      password: 'test-password',
    };

    it('saves a hashed password and returns a JWT with a sanitized user', async () => {
      mockUsersService.createUser.mockImplementationOnce(async (user) => ({ id: 1, ...user }));
      mockJwtService.sign.mockReturnValue('signup-token');

      const session = await service.register(credentials);
      const [savedUser] = mockUsersService.createUser.mock.calls[0];

      expect(savedUser).toMatchObject({
        username: credentials.username,
        email: credentials.email,
        provider: 'local',
        profileCompleted: false,
      });
      expect(await bcrypt.compare(credentials.password, savedUser.passwordHash)).toBe(true);
      expect(mockJwtService.sign).toHaveBeenCalledWith({ sub: 1, email: credentials.email });
      expect(session.accessToken).toBe('signup-token');
      expect(session.user).not.toHaveProperty('passwordHash');
      expect(session.user).not.toHaveProperty('password');
    });

    it('rejects passwords that bcrypt would truncate', async () => {
      await expect(
        service.register({ ...credentials, password: '가'.repeat(25) }),
      ).rejects.toThrow(BadRequestException);

      expect(mockUsersService.createUser).not.toHaveBeenCalled();
    });
  });
});
