import { Controller, Logger } from '@nestjs/common';
import { EventPattern, Payload } from '@nestjs/microservices';
import { ChatGateway } from './chat.gateway';
import { MESSAGE_CREATED_TOPIC, MessageChangedEvent } from './chat-events';
import { Message } from '../messages/entities/message.entity';

// Kafka consumer: relays stored messages and their changes to the sockets connected to this instance.
// Persistence happens in the gateway before publishing, so this only broadcasts.
@Controller()
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(private readonly chatGateway: ChatGateway) {}

  @EventPattern(MESSAGE_CREATED_TOPIC)
  async handleMessageEvent(@Payload() payload: unknown): Promise<void> {
    if (isMessageChange(payload)) {
      await this.chatGateway.broadcastMessageChange(payload.messageId);
      return;
    }
    if (!isStoredMessage(payload)) {
      this.logger.warn(`Skipping malformed ${MESSAGE_CREATED_TOPIC} event`);
      return;
    }
    // Awaited so events of one room keep their order while membership is checked.
    await this.chatGateway.broadcastMessage(payload);
  }
}

function isMessageChange(payload: unknown): payload is MessageChangedEvent {
  if (typeof payload !== 'object' || payload === null) return false;
  const { type, messageId } = payload as Record<string, unknown>;
  return type === 'message.changed' && Number.isInteger(messageId);
}

function isStoredMessage(payload: unknown): payload is Message {
  if (typeof payload !== 'object' || payload === null) return false;
  const { id, roomId } = payload as Record<string, unknown>;
  return (
    Number.isInteger(id) && Number.isInteger(roomId) && (roomId as number) > 0
  );
}
