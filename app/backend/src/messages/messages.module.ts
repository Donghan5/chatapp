import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Message } from './entities/message.entity';
import { MessageService } from './messages.service';
import { MessageEventPublisher } from './message-event.publisher';
import { MessageController } from './messages.controller';
import { Reaction } from './entities/reaction.entity';
import { ChatRoomModule } from '../chat-rooms/chat-rooms.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([Message, Reaction]),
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
    providers: [MessageService, MessageEventPublisher],
    controllers: [MessageController],
    // ChatService injects the same Kafka client.
    exports: [MessageService, MessageEventPublisher, ClientsModule],
})
export class MessageModule { }

