import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ChatService } from './chat.service';
import { Message } from '../messages/entities/message.entity';

// Never open a real Redis connection from unit tests.
const redis = {
  status: 'ready',
  set: jest.fn(),
  del: jest.fn(),
  get: jest.fn(),
  quit: jest.fn(),
  disconnect: jest.fn(),
};
jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn(() => redis),
}));

describe('ChatService', () => {
  let service: ChatService;

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatService,
        { provide: 'KAFKA_SERVICE', useValue: { emit: jest.fn() } },
        { provide: getRepositoryToken(Message), useValue: {} },
      ],
    }).compile();

    service = module.get<ChatService>(ChatService);
  });

  afterEach(() => jest.restoreAllMocks());

  it('stores the socket session with a 24h expiry', async () => {
    await service.addUser(1, 'socket-1');
    expect(redis.set).toHaveBeenCalledWith(
      'user:session:1',
      'socket-1',
      'EX',
      86400,
    );
  });

  it('closes the Redis connection on shutdown', async () => {
    await service.onModuleDestroy();
    expect(redis.quit).toHaveBeenCalled();
  });

  it('falls back to disconnect when quit fails on an already-closed connection', async () => {
    redis.quit.mockRejectedValueOnce(new Error('Connection is closed.'));
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(redis.disconnect).toHaveBeenCalled();
  });

  it('removes the socket session', async () => {
    await service.removeUser(1);
    expect(redis.del).toHaveBeenCalledWith('user:session:1');
  });
});
