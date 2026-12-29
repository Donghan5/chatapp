import { Logger } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { MessageEventPublisher } from './message-event.publisher';
import { MessageService } from './messages.service';
import { Message } from './entities/message.entity';

describe('MessageEventPublisher (outbox)', () => {
  const kafkaClient = { emit: jest.fn() };
  const messageService = {
    markPublished: jest.fn(),
    findUnpublishedMessages: jest.fn(),
  };
  const publisher = new MessageEventPublisher(
    kafkaClient as never,
    messageService as unknown as MessageService,
  );
  const message = (id: number) =>
    ({ id, roomId: 10, content: 'hi' }) as Message;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    kafkaClient.emit.mockReturnValue(of(undefined));
  });
  afterEach(() => {
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  describe('publish', () => {
    it('publishes keyed by room and marks the message published', async () => {
      await expect(publisher.publish(message(100))).resolves.toBe(true);
      expect(kafkaClient.emit).toHaveBeenCalledWith('chat.message.create', {
        key: '10',
        value: message(100),
      });
      expect(messageService.markPublished).toHaveBeenCalledWith(100);
    });

    it('leaves the message unpublished when Kafka rejects it', async () => {
      kafkaClient.emit.mockReturnValue(
        throwError(() => new Error('broker unavailable')),
      );

      await expect(publisher.publish(message(100))).resolves.toBe(false);
      expect(messageService.markPublished).not.toHaveBeenCalled();
    });

    it('still reports success when only the published marker fails to save', async () => {
      messageService.markPublished.mockRejectedValue(new Error('db down'));
      await expect(publisher.publish(message(100))).resolves.toBe(true);
    });
  });

  describe('publishChange', () => {
    it('publishes a reference to the message, keyed by room', async () => {
      await publisher.publishChange(100, 10);
      expect(kafkaClient.emit).toHaveBeenCalledWith('chat.message.create', {
        key: '10',
        value: { type: 'message.changed', messageId: 100, roomId: 10 },
      });
      expect(messageService.markPublished).not.toHaveBeenCalled();
    });

    it('does not reject when Kafka is unavailable', async () => {
      kafkaClient.emit.mockReturnValue(
        throwError(() => new Error('broker unavailable')),
      );
      await expect(publisher.publishChange(100, 10)).resolves.toBeUndefined();
    });
  });

  describe('relayPending', () => {
    it('re-publishes recent unpublished messages, skipping the grace period', async () => {
      messageService.findUnpublishedMessages.mockResolvedValue([
        message(1),
        message(2),
      ]);

      await publisher.relayPending();

      // 15 minutes back, skipping the last 5 seconds, 100 at a time.
      expect(messageService.findUnpublishedMessages).toHaveBeenCalledWith(
        15 * 60_000,
        5_000,
        100,
      );
      expect(messageService.markPublished.mock.calls).toEqual([[1], [2]]);
    });

    it('stops the batch at the first failure and retries on a later tick', async () => {
      messageService.findUnpublishedMessages.mockResolvedValue([
        message(1),
        message(2),
      ]);
      kafkaClient.emit.mockReturnValue(
        throwError(() => new Error('broker unavailable')),
      );

      await publisher.relayPending();

      expect(kafkaClient.emit).toHaveBeenCalledTimes(1);
      expect(messageService.markPublished).not.toHaveBeenCalled();
    });

    it('does not run two relays at once', async () => {
      let release!: (value: Message[]) => void;
      messageService.findUnpublishedMessages.mockReturnValue(
        new Promise((resolve) => (release = resolve)),
      );

      const first = publisher.relayPending();
      await publisher.relayPending();
      release([]);
      await first;

      expect(messageService.findUnpublishedMessages).toHaveBeenCalledTimes(1);
    });
  });
});
