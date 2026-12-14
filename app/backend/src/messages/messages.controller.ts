import { Controller, Get, Post, Query, Body, Request, BadRequestException, ParseIntPipe, Param, Patch, Delete, UseGuards, ValidationPipe } from "@nestjs/common";
import { MessageService } from "./messages.service";
import { CreateMessageDto } from "./dto/create-messages.dto";
import { UseInterceptors, UploadedFile } from '@nestjs/common';
import { diskStorage } from 'multer';
import { FileInterceptor } from "@nestjs/platform-express";
import { extname } from 'path';
import { unlink } from 'fs/promises';
import { JwtAuthGuard } from '../auth/jwt-auth-guard';

@Controller('messages')
@UseGuards(JwtAuthGuard)
export class MessageController {
	constructor(private readonly messageService: MessageService) { }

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
        @Body('content') content: string,
    ) {
        if (!content || content.trim().length === 0) {
            throw new BadRequestException('Content cannot be empty');
        }
        return this.messageService.editMessage(req.user.id, id, content.trim());
    }

	@Delete(':id')
	async deleteMessage(
			@Request() req,
			@Param('id', ParseIntPipe) id: number,
	) {
			return this.messageService.deleteMessage(req.user.id, id);
	}

	@Post(':id/reactions')
	addReaction(
		@Request() req,
		@Param('id', ParseIntPipe) messageId: number,
		@Body('emoji') emoji: string
	) {
		return this.messageService.addReaction(req.user.id, messageId, emoji);
	}


	@Post('upload')
	@UseInterceptors(FileInterceptor('file', {
		storage: diskStorage({
			destination: './uploads/messages',
			filename: (req, file, cb) => {
				const uniqueName = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
				cb(null, `${uniqueName}${extname(file.originalname)}`);
			}
		}),
		limits: { fileSize: 10 * 1024 * 1024 },
	}))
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
