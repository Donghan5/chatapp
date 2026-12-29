import { Controller, Get, Post, Query, Body, Request, BadRequestException, ParseIntPipe, Param, Patch, Delete, UseGuards, ValidationPipe } from "@nestjs/common";
import { MessageService } from "./messages.service";
import { MessageEventPublisher } from "./message-event.publisher";
import { CreateMessageDto } from "./dto/create-messages.dto";
import { UseInterceptors, UploadedFile } from '@nestjs/common';
import { diskStorage } from 'multer';
import { FileInterceptor } from "@nestjs/platform-express";
import { extname } from 'path';
import { unlink } from 'fs/promises';
import { JwtAuthGuard } from '../auth/jwt-auth-guard';

// Joined emoji (families, flags, skin tones) take many UTF-16 units.
const MAX_EMOJI_LENGTH = 32;

const MESSAGE_UPLOAD_OPTIONS = {
	storage: diskStorage({
		destination: './uploads/messages',
		filename: (req, file, cb) => {
			const uniqueName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
			cb(null, `${uniqueName}${extname(file.originalname)}`);
		},
	}),
	limits: { fileSize: 10 * 1024 * 1024 },
};

@Controller('messages')
@UseGuards(JwtAuthGuard)
export class MessageController {
	constructor(
		private readonly messageService: MessageService,
		private readonly messageEventPublisher: MessageEventPublisher,
	) { }

	@Get()
	async getMessagesByRoom(
		@Request() req,
		@Query('roomId', ParseIntPipe) roomId: number,
		@Query('cursor', new ParseIntPipe({ optional: true })) cursor?: number,
		@Query('after', new ParseIntPipe({ optional: true })) afterMessageId?: number,
		@Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
	) {
		if (afterMessageId !== undefined) {
			return this.messageService.getMessagesAfter(req.user.id, roomId, afterMessageId, limit ?? 100);
		}
		return this.messageService.getMessagesByRoom(req.user.id, roomId, cursor, limit ?? 20);
	}

	@Post()
	async createMessage(
		@Request() req,
		@Body(new ValidationPipe({ whitelist: true, transform: true })) createMessageDto: CreateMessageDto,
	) {
		return this.messageService.createMessage(req.user.id, createMessageDto);
	}

	@Get('search')
	searchMessages(
		@Request() req,
		@Query('q') query: string,
		@Query('roomId') roomId?: string,
	) {
		if (!query || query.trim().length < 2) {
			throw new BadRequestException('Query must be at least 2 characters');
		}

		return this.messageService.searchMessages(
			req.user.id,
			query.trim(),
			roomId ? parseInt(roomId, 10) : undefined,
		);
	}

	@Patch(':id')
    async editMessage(
        @Request() req,
        @Param('id', ParseIntPipe) id: number,
        @Body('content') content: unknown,
    ) {
        if (typeof content !== 'string' || content.trim().length === 0) {
            throw new BadRequestException('Content cannot be empty');
        }
        const message = await this.messageService.editMessage(req.user.id, id, content.trim());
        this.announceChange(message.id, message.roomId);
        return message;
    }

	@Delete(':id')
	async deleteMessage(
			@Request() req,
			@Param('id', ParseIntPipe) id: number,
	): Promise<void> {
			const message = await this.messageService.deleteMessage(req.user.id, id);
			this.announceChange(message.id, message.roomId);
	}

	@Post(':id/reactions')
	async addReaction(
		@Request() req,
		@Param('id', ParseIntPipe) messageId: number,
		@Body('emoji') emoji: unknown
	) {
		if (typeof emoji !== 'string' || emoji.trim().length === 0 || emoji.length > MAX_EMOJI_LENGTH) {
			throw new BadRequestException('emoji must be a short non-empty string');
		}
		const { roomId, reaction } = await this.messageService.addReaction(req.user.id, messageId, emoji);
		this.announceChange(messageId, roomId);
		return reaction;
	}

	// Not awaited: the change is stored, so the response must not wait on Kafka.
	private announceChange(messageId: number, roomId: number): void {
		void this.messageEventPublisher.publishChange(messageId, roomId);
	}


	@Post('upload')
	@UseInterceptors(FileInterceptor('file', MESSAGE_UPLOAD_OPTIONS))
	async uploadFile(
		@UploadedFile() file: Express.Multer.File,
		@Request() req,
		@Body('roomId') roomId: string,
	) {
		if (!file) {
			throw new BadRequestException('File is required');
		}

		// Multer has already written the file; remove it when the request is rejected.
		try {
			const numericRoomId = Number(roomId);
			if (!Number.isInteger(numericRoomId) || numericRoomId <= 0) {
				throw new BadRequestException('roomId must be a positive integer');
			}

			const isImage = file.mimetype.startsWith('image/');
			return await this.messageService.createFileMessage(
				req.user.id,
				numericRoomId,
				`/uploads/messages/${file.filename}`,
				file.originalname,
				isImage ? 'image' : 'file',
				file.mimetype,
			);
		} catch (error) {
			await unlink(file.path).catch(() => undefined);
			throw error;
		}
	}
}
