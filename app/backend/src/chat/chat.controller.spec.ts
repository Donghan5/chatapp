import { Logger } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ChatGateway } from './chat.gateway';
import { createBroadcastConsumerGroupId } from './chat-events';

describe('ChatController (Kafka fan-out consumer)', () => {
  const chatGateway = {
    broadcastMessage: jest.fn(),
    broadcastMessageChange: jest.fn(),
  };
  const controller = new ChatController(chatGateway as unknown as ChatGateway);

  afterEach(() => jest.restoreAllMocks());
  beforeEach(() => jest.clearAllMocks());

  it('broadcasts a stored message to its room on this instance', async () => {
    const message = { id: 100, roomId: 10, senderId: 1, content: 'hi' };
    await controller.handleMessageEvent(message);
    expect(chatGateway.broadcastMessage).toHaveBeenCalledWith(message);
  });

  it('broadcasts a message change by id', async () => {
    await controller.handleMessageEvent({
      type: 'message.changed',
      messageId: 100,
      roomId: 10,
    });
    expect(chatGateway.broadcastMessageChange).toHaveBeenCalledWith(100);
    expect(chatGateway.broadcastMessage).not.toHaveBeenCalled();
  });

  it.each([
    { type: 'message.changed', roomId: 10 },
    null,
    'text',
    { roomId: 10 },
    { id: 100 },
    { id: 100, roomId: '10' },
  ])('ignores malformed event %p', async (payload) => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await controller.handleMessageEvent(payload);
    expect(chatGateway.broadcastMessage).not.toHaveBeenCalled();
    expect(chatGateway.broadcastMessageChange).not.toHaveBeenCalled();
  });
});

describe('createBroadcastConsumerGroupId', () => {
  it('gives every process its own consumer group so each receives every event', () => {
    const first = createBroadcastConsumerGroupId();
    expect(first).toMatch(/^chat-broadcast-/);
    expect(createBroadcastConsumerGroupId()).not.toBe(first);
  });
});
