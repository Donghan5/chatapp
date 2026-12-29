import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ClientKafka } from '@nestjs/microservices';
import { lastValueFrom } from 'rxjs';
import { MessageService } from './messages.service';
import { Message } from './entities/message.entity';
import { MESSAGE_CREATED_TOPIC, MessageChangedEvent } from '../chat/chat-events';

const RELAY_INTERVAL_MS = 10_000;
// Give the send path time to publish before the relay steps in.
const RELAY_GRACE_MS = 5_000;
// Bounded so an un-migrated database (published_at NULL on old rows) is never re-broadcast.
const RELAY_LOOKBACK_MS = 15 * 60_000;
const RELAY_BATCH_SIZE = 100;

// Transactional-outbox publisher. The message row is the outbox record: published_at stays
// NULL until Kafka accepts the event, so a crash or broker failure between INSERT and
// publish is recovered by the relay. Delivery is at-least-once; clients dedupe by message id.
@Injectable()
export class MessageEventPublisher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MessageEventPublisher.name);
  private relayTimer?: NodeJS.Timeout;
  private relayRunning = false;

  constructor(
    @Inject('KAFKA_SERVICE') private readonly kafkaClient: ClientKafka,
    private readonly messageService: MessageService,
  ) {}

  onModuleInit(): void {
    this.relayTimer = setInterval(
      () => void this.relayPending(),
      RELAY_INTERVAL_MS,
    );
    this.relayTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.relayTimer);
  }

  // Resolves false instead of throwing: the message is already stored and the caller
  // only decides whether to fall back to a local broadcast.
  async publish(message: Message): Promise<boolean> {
    try {
      await lastValueFrom(
        this.kafkaClient.emit(MESSAGE_CREATED_TOPIC, {
          key: String(message.roomId),
          value: message,
        }),
        { defaultValue: undefined },
      );
    } catch (error) {
      this.logger.warn(
        `Publishing message ${message.id} to ${MESSAGE_CREATED_TOPIC} failed; the relay will retry`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }

    try {
      await this.messageService.markPublished(message.id);
    } catch (error) {
      // The event is out; at worst the relay publishes it once more.
      this.logger.warn(
        `Marking message ${message.id} as published failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
    return true;
  }

  // Best-effort and never rejects: the change is already stored. There is no outbox for
  // changes, so if Kafka is down open clients see it only when they load the room again.
  async publishChange(messageId: number, roomId: number): Promise<void> {
    const event: MessageChangedEvent = {
      type: 'message.changed',
      messageId,
      roomId,
    };
    try {
      await lastValueFrom(
        this.kafkaClient.emit(MESSAGE_CREATED_TOPIC, {
          key: String(roomId),
          value: event,
        }),
        { defaultValue: undefined },
      );
    } catch (error) {
      this.logger.warn(
        `Publishing the change of message ${messageId} failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async relayPending(): Promise<void> {
    if (this.relayRunning) return;
    this.relayRunning = true;
    try {
      const pending = await this.messageService.findUnpublishedMessages(
        RELAY_LOOKBACK_MS,
        RELAY_GRACE_MS,
        RELAY_BATCH_SIZE,
      );
      for (const message of pending) {
        if (!(await this.publish(message))) break; // broker still down; try next tick
      }
    } catch (error) {
      this.logger.error(
        'Outbox relay failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.relayRunning = false;
    }
  }
}
