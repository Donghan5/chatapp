import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Message } from './entities/message.entity';
import { MessageService } from './messages.service';
import { MessageController } from './messages.controller';
import { Reaction } from './entities/reaction.entity';
import { ChatRoomModule } from '../chat-rooms/chat-rooms.module';

@Module({
    imports: [TypeOrmModule.forFeature([Message, Reaction]), ChatRoomModule],
    providers: [MessageService],
    controllers: [MessageController],
    exports: [MessageService],
})
export class MessageModule { }

