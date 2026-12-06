import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let server: Server;
  let app: INestApplication;
  let controller: AuthController;
  let authService: AuthService;

  // Mock AuthService
  const mockAuthService = {
    login: jest.fn(),
    validateLocalUser: jest.fn(),
    register: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    server = app.getHttpServer<Server>();
    controller = module.get<AuthController>(AuthController);
    authService = module.get<AuthService>(AuthService);
  });

  afterEach(async () => {
    await app.close();
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  // ============================================
  // POST /auth/login
  // ============================================
  describe('login', () => {
    it('should return access token and user on successful login', async () => {
      const mockUser = { id: 1, email: 'test@example.com' };
      const mockResponse = {
        accessToken: 'jwt-token-here',
        user: mockUser,
      };

      mockAuthService.login.mockResolvedValue(mockResponse);

      // Simulate request object with user attached by LocalAuthGuard
      const req = { user: mockUser };

      const result = await controller.login(req);

      expect(authService.login).toHaveBeenCalledWith(mockUser);
      expect(result).toEqual(mockResponse);
    });
  });

  // ============================================
  // GET /auth/me
  // ============================================
  describe('getProfile', () => {
    it('should return the authenticated user', () => {
      const mockUser = { id: 1, email: 'test@example.com', username: 'testuser' };
      const req = { user: mockUser };

      const result = controller.getProfile(req);

      expect(result).toEqual(mockUser);
    });
  });

  describe('POST /api/auth/register', () => {
    it('passes validated signup fields to the service and returns the session', async () => {
      const credentials = { username: 'testuser', email: 'test@example.com', password: 'password' };
      const session = { accessToken: 'jwt-token', user: { id: 1, email: credentials.email } };
      mockAuthService.register.mockResolvedValue(session);

      await request(server)
        .post('/api/auth/register')
        .send({ ...credentials, email: `  ${credentials.email}  `, provider: 'google', profileCompleted: true })
        .expect(201, session);

      expect(mockAuthService.register).toHaveBeenCalledWith(credentials);
    });

    it.each([undefined, '1234567'])('returns 400 for invalid password %p', async (password) => {
      await request(server)
        .post('/api/auth/register')
        .send({ username: 'testuser', email: 'test@example.com', password })
        .expect(400);

      expect(mockAuthService.register).not.toHaveBeenCalled();
    });
  });
});
