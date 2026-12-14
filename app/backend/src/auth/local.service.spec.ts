import { UnauthorizedException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { hash } from 'bcrypt';
import { User } from '../users/entities/user.entity';
import { LocalService } from './local.service';

describe('LocalService', () => {
  const repository = { findOne: jest.fn(), find: jest.fn() };
  const password = 'existing-password';
  let service: LocalService;
  let legacyUser: Pick<User, 'id' | 'email' | 'provider' | 'passwordHash'>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        LocalService,
        { provide: getRepositoryToken(User), useValue: repository },
      ],
    }).compile();
    service = moduleRef.get(LocalService);
    legacyUser = {
      id: 1,
      email: 'Legacy@example.com',
      provider: 'local',
      passwordHash: await hash(password, 4),
    };
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('accepts a unique legacy email with different case and surrounding whitespace', async () => {
    repository.findOne.mockResolvedValue(null);
    repository.find.mockResolvedValue([legacyUser]);

    const user = await service.validateUser('  LEGACY@example.com  ', password);

    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: expect.objectContaining({ objectLiteralParameters: { normalizedEmail: 'legacy@example.com' } }) }, take: 2 }),
    );
    expect(user.id).toBe(legacyUser.id);
    expect(user).not.toHaveProperty('passwordHash');
  });

  it('uses the exact stored address when it matches', async () => {
    repository.findOne.mockResolvedValue(legacyUser);

    await expect(service.validateUser(legacyUser.email, password)).resolves.toMatchObject({ id: 1 });
    expect(repository.find).not.toHaveBeenCalled();
  });

  it('requires an exact address when normalized lookup is ambiguous', async () => {
    repository.findOne.mockResolvedValue(null);
    repository.find.mockResolvedValue([legacyUser, { ...legacyUser, id: 2 }]);

    await expect(service.validateUser('legacy@example.com', password)).rejects.toThrow(UnauthorizedException);
  });
});
