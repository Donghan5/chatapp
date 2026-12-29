import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';

// Published after a message is stored; consumed by every backend instance to fan the
// message out to its own sockets. Reuses the topic start-dev-env.sh already creates.
export const MESSAGE_CREATED_TOPIC = 'chat.message.create';

// Sent on the same topic with the same key (roomId), so an edit, deletion or reaction
// normally follows its message. It names the message instead of carrying its state: each
// consumer reads the row when it broadcasts, so concurrent changes published out of order
// still end on the latest state.
export interface MessageChangedEvent {
  type: 'message.changed';
  messageId: number;
  roomId: number;
}

// Socket.IO rooms live in process memory, so every instance must receive every event.
// Kafka delivers each event once per consumer group, hence one group per process.
// A new group starts at the latest offset, so a restarted instance does not replay history.
export function createBroadcastConsumerGroupId(): string {
  return `chat-broadcast-${hostname()}-${randomUUID().slice(0, 8)}`;
}
