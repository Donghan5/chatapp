import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  CreateDateColumn,
  Index,
  OneToMany,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { ChatRoom } from '../../chat-rooms/entities/chat-room.entity';
import { Reaction } from './reaction.entity';

export enum MessageStatus {
  SENT = 'sent',
  DELIVERED = 'delivered',
  READ = 'read',
  DELETED = 'deleted',
}

@Entity('messages')
// Idempotency key for retried sends. Postgres allows many NULLs, so legacy rows
// and HTTP-created messages without a key are unaffected.
@Index('uq_messages_sender_client_message_id', ['senderId', 'clientMessageId'], { unique: true })
// Lets the outbox relay find recent unpublished rows without scanning history.
@Index('idx_messages_unpublished', ['createdAt'], { where: 'published_at IS NULL' })
export class Message {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  content: string;

  @Index('idx_messages_search', { synchronize: false })
  @Column({
    name: 'search_vector',
    type: 'tsvector',
    nullable: true,
    select: false,
  })
  searchVector: string;

  @Column({
    type: 'enum',
    enum: MessageStatus,
    default: MessageStatus.SENT,
  })
  status: MessageStatus;

  @ManyToOne(() => User)
  sender: User;

  @Column()
  senderId: number;

  @ManyToOne(() => ChatRoom)
  room: ChatRoom;

  @Column()
  roomId: number;

  @Column({ name: 'client_message_id', type: 'uuid', nullable: true })
  clientMessageId: string | null;

  // Outbox marker: NULL until the created-event reached Kafka. Unpublished rows are
  // re-published by a retried send or by MessageEventPublisher's relay.
  @Column({ name: 'published_at', type: 'timestamp', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  deliveredAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  readAt: Date;

  // File/image upload
  @Column({ nullable: true })
  fileUrl: string;

  @Column({ nullable: true })
  fileName: string;

  @Column({ nullable: true })
  fileType: string; // 'image' | 'file'

  @Column({ nullable: true })
  mimeType: string;

  @OneToMany(() => Reaction, (reaction) => reaction.message)
  reactions: Reaction[];
}
