import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { ChatRoom } from '../../chat-rooms/entities/chat-room.entity';
import { Message } from '../../messages/entities/message.entity';
import { RoomParticipant } from '../../chat-rooms/entities/room-participant.entity';
import { Friend } from '../../friends/entities/friend.entity';

/*
	User settings (basic)
*/
export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
  isPushEnabled: boolean;
  isMarketingAgreed: boolean;
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 100, nullable: true })
  username: string;

  @Column({ length: 100, unique: true })
  email: string;

  // Never loaded by default, so joined users (message senders, room participants)
  // cannot leak it. Credential checks must select it explicitly.
  @Column({ name: 'password_hash', nullable: true, select: false })
  passwordHash: string;

  @Column({ length: 50 })
  provider: string;

  @Column({ name: 'profile_completed', default: false })
  profileCompleted: boolean;

  @Column({ length: 255, nullable: true })
  avatarUrl: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ name: 'social_id', nullable: true })
  socialId: string;

  @Column({ length: 100, nullable: true })
  statusMessage: string;

  @Column({
    type: 'jsonb',
    default: { theme: 'system', isPushEnabled: true, isMarketingAgreed: false },
  })
  settings: UserSettings;

  // Chat room which user made
  @OneToMany(() => ChatRoom, (chatRoom) => chatRoom.createdBy)
  createdChatRooms: ChatRoom[];

  @OneToMany(() => Message, (message) => message.sender)
  messages: Message[];

  @OneToMany(() => RoomParticipant, (roomParticipant) => roomParticipant.user)
  participatingRooms: RoomParticipant[];

  @OneToMany(() => Friend, (friend) => friend.requester)
  sentFriendRequests: Friend[];

  @OneToMany(() => Friend, (friend) => friend.recipient)
  receivedFriendRequests: Friend[];
}

