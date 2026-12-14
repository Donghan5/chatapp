import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ChatService } from './chat.service';
import { ChatGateway } from './chat.gateway';
import { ChatController } from './chat.controller';
import { MessageEventPublisher } from './message-event.publisher';
import { Message } from '../messages/entities/message.entity';
import { ChatRoom } from '../chat-rooms/entities/chat-room.entity';
import { User } from '../users/entities/user.entity';
import { AuthModule } from '../auth/auth.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MessageModule } from '../messages/messages.module';
import { ChatRoomModule } from '../chat-rooms/chat-rooms.module';

@Module({
    imports: [
        ConfigModule,
        TypeOrmModule.forFeature([Message, ChatRoom, User]),
        AuthModule,
        MessageModule,
        ChatRoomModule,
        ClientsModule.registerAsync([
            {
                name: 'KAFKA_SERVICE',
                imports: [ConfigModule],
                inject: [ConfigService],
                useFactory: (configService: ConfigService) => ({
                    transport: Transport.KAFKA,
                    options: {
                        client: {
                            clientId: 'chat-app',
                            brokers: [configService.get('KAFKA_BROKERS') || 'localhost:9092'],
                        },
                        consumer: {
                            groupId: 'chat-producer-group',
                        },
                    },
                }),
            },
        ]),
    ],
    controllers: [ChatController],
    providers: [ChatGateway, ChatService, MessageEventPublisher],
})
export class ChatModule { }
