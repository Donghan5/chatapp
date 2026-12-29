import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatService } from './chat.service';
import { ChatGateway } from './chat.gateway';
import { ChatController } from './chat.controller';
import { Message } from '../messages/entities/message.entity';
import { ChatRoom } from '../chat-rooms/entities/chat-room.entity';
import { User } from '../users/entities/user.entity';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule } from '@nestjs/config';
import { MessageModule } from '../messages/messages.module';
import { ChatRoomModule } from '../chat-rooms/chat-rooms.module';

@Module({
    imports: [
        ConfigModule,
        TypeOrmModule.forFeature([Message, ChatRoom, User]),
        AuthModule,
        MessageModule,
        ChatRoomModule,
    ],
    controllers: [ChatController],
    providers: [ChatGateway, ChatService],
})
export class ChatModule { }
