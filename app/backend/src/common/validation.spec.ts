import { BadRequestException } from '@nestjs/common';
import { createValidationPipe } from './validation';
import { UpdateChatRoomDto } from '../chat-rooms/dto/update-chat-room.dto';
import {
  UpdateProfileDto,
  UpdateSettingsDto,
} from '../users/dto/update-user.dto';

describe('createValidationPipe', () => {
  const validate = (metatype: new () => object, body: object) =>
    createValidationPipe().transform(body, { type: 'body', metatype });

  it('drops properties the DTO does not declare', async () => {
    await expect(
      validate(UpdateProfileDto, { username: 'a', passwordHash: 'x' }),
    ).resolves.toEqual({ username: 'a' });
  });

  it('keeps every user setting', async () => {
    const settings = {
      theme: 'dark',
      isPushEnabled: false,
      isMarketingAgreed: true,
    };
    await expect(validate(UpdateSettingsDto, settings)).resolves.toEqual(
      settings,
    );
  });

  it.each([null, '  ', 1])('rejects room name %p', async (name) => {
    await expect(validate(UpdateChatRoomDto, { name })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('allows a room update without a name', async () => {
    await expect(
      validate(UpdateChatRoomDto, { description: 'd' }),
    ).resolves.toEqual({ description: 'd' });
  });
});
