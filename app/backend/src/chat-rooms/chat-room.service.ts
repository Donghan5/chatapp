import {
    Injectable,
    InternalServerErrorException,
    BadRequestException,
    NotFoundException,
    ForbiddenException,
} from '@nestjs/common';
import { CreateChatRoomDto } from './dto/create-chat-room.dto';
import { ChatRoom } from './entities/chat-room.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In, Not, MoreThan } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { RoomParticipant } from './entities/room-participant.entity';
import { UpdateChatRoomDto } from './dto/update-chat-room.dto';

@Injectable()
export class ChatRoomService {
    constructor(
        @InjectRepository(ChatRoom)
        private chatRoomRepository: Repository<ChatRoom>,
        @InjectRepository(User)
        private userRepository: Repository<User>,
        @InjectRepository(RoomParticipant)
        private roomParticipantRepository: Repository<RoomParticipant>,
        private dataSource: DataSource,
    ) { }

    // Membership policy: group rooms are joined only by invitation from a member;
    // direct-message rooms always hold exactly two people and are reused per pair.
    async createChatRoom(
        createChatRoomDto: CreateChatRoomDto,
        creatorId: number,
    ): Promise<ChatRoom> {
        if (!createChatRoomDto.isGroup) {
            const otherUserIds = (createChatRoomDto.inviteUserIds ?? []).filter((id) => id !== creatorId);
            if (otherUserIds.length !== 1) {
                throw new BadRequestException('A direct message room needs exactly one other user');
            }
            return this.findOrCreateDMRoom(creatorId, otherUserIds[0]);
        }
        return this.createRoomWithParticipants(createChatRoomDto, creatorId);
    }

    private async createRoomWithParticipants(
        createChatRoomDto: CreateChatRoomDto,
        creatorId: number,
    ): Promise<ChatRoom> {
        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();
        await queryRunner.startTransaction();

        try {
            const manager = queryRunner.manager;

            let roomName = createChatRoomDto.name;
            if (!createChatRoomDto.isGroup && !roomName) {
                roomName = '';
            } else if (!roomName) {
                const creator = await manager.findOne(User, { where: { id: creatorId } });
                const names = [creator?.username || creator?.email?.split('@')[0]];
                if (createChatRoomDto.inviteUserIds?.length) {
                    const invitedUsers = await manager.find(User, { where: { id: In(createChatRoomDto.inviteUserIds) } });
                    names.push(...invitedUsers.map(u => u.username || u.email?.split('@')[0]));
                }
                roomName = names.filter(n => n).join(', ') || 'New Chat';
            }

            const newRoom = manager.create(ChatRoom, {
                name: roomName,
                isGroupChat: createChatRoomDto.isGroup,
                createdBy: { id: creatorId },
                description: '',
            });

            const savedRoom = await manager.save(newRoom);

            await this.addParticipant(manager, savedRoom.id, creatorId, true);

            if (createChatRoomDto.inviteUserIds) {
                for (const userId of createChatRoomDto.inviteUserIds) {
                    await this.addParticipant(manager, savedRoom.id, userId, false);
                }
            }

            await queryRunner.commitTransaction();
            return savedRoom;
        } catch (error) {
            await queryRunner.rollbackTransaction();
            console.error(error);
            throw new InternalServerErrorException('Failed to create chat room');
        } finally {
            await queryRunner.release();
        }
    }

    private async addParticipant(
        manager: EntityManager,
        roomId: number,
        userId: number,
        isAdmin: boolean = false,
    ) {
        const participant = manager.create(RoomParticipant, {
            user: { id: userId } as User,
            room: { id: roomId } as ChatRoom,
            role: isAdmin ? 'admin' : 'user',
        });

        await manager.save(participant);
    }

    async getMyChatRooms(userId: number): Promise<ChatRoom[]> {
        const myRoomIds = await this.roomParticipantRepository.find({
            where: { userId },
            select: ['roomId'],
        });

        if (myRoomIds.length === 0) return [];

        const rooms = await this.chatRoomRepository.find({
            where: { id: In(myRoomIds.map(r => r.roomId)) },
            relations: ['participants', 'participants.user', 'createdBy'],
            order: { lastMessageAt: 'DESC' },
        });

        const roomsWithUnread = await Promise.all(
            rooms.map(async (room) => {
                const myParticipant = room.participants.find(p => p.userId === userId);
                const lastReadAt = myParticipant?.lastReadAt || new Date(0);

                let displayName = room.name;
                if (!room.isGroupChat) {
                    console.log('[getMyChatRooms] userId:', userId, 'type:', typeof userId);
                    console.log('[getMyChatRooms] participants:', JSON.stringify(room.participants.map(p => ({
                        userId: p.userId,
                        userIdFromUser: p.user?.id,
                        userIdType: typeof p.user?.id
                    }))));

                    const otherParticipant = room.participants.find(p => p.user.id !== userId);
                    console.log('[getMyChatRooms] otherParticipant:', JSON.stringify(otherParticipant));
                    console.log('[getMyChatRooms] username:', otherParticipant?.user?.username);
                    console.log('[getMyChatRooms] email:', otherParticipant?.user?.email);
                    if (otherParticipant) {
                        displayName = otherParticipant.user.username 
                            || otherParticipant.user.email?.split('@')[0] 
                            || room.name 
                            || 'Unknown';
                    }
                }
                console.log('[getMyChatRooms] Final displayName:', displayName);
                const unreadCount = await this.dataSource.getRepository('Message').count({
                    where: {
                        roomId: room.id,
                        createdAt: MoreThan(lastReadAt),
                        senderId: Not(userId),
                    }
                });

                return {
                    ...room,
                    name: displayName,
                    unreadCount,
                };
            })
        );

        return roomsWithUnread as unknown as ChatRoom[];
    }

    // Single room membership policy shared by HTTP (messages, room detail, invite)
    // and Socket.IO (joinRoom, sendMessage, typing, markAsRead).
    async isRoomMember(userId: number, roomId: number): Promise<boolean> {
        return this.roomParticipantRepository.exists({ where: { userId, roomId } });
    }

    async filterRoomMembers(roomId: number, userIds: number[]): Promise<number[]> {
        const members = await this.roomParticipantRepository.find({
            where: { roomId, userId: In(userIds) },
            select: ['userId'],
        });
        return members.map((member) => member.userId);
    }

    // A missing room is also reported as Forbidden so non-members cannot probe room ids.
    async assertRoomMember(userId: number, roomId: number): Promise<void> {
        if (!(await this.isRoomMember(userId, roomId))) {
            throw new ForbiddenException('You are not a member of this room');
        }
    }

    async getChatRoomForMember(roomId: number, requesterId: number): Promise<ChatRoom> {
        await this.assertRoomMember(requesterId, roomId);
        return this.getChatRoomById(roomId, requesterId);
    }

    async getChatRoomById(roomId: number, requesterId?: number): Promise<ChatRoom> {
        const room = await this.chatRoomRepository.findOne({
            where: { id: roomId },
            relations: ['participants', 'participants.user', 'createdBy'],
        });

        if (!room) throw new NotFoundException('Chat room not found');
        
        if (!room.isGroupChat && requesterId) {
        const otherParticipant = room.participants.find(p => p.user.id !== requesterId);
        if (otherParticipant) {
            room.name = otherParticipant.user.username 
                || otherParticipant.user.email?.split('@')[0] 
                || room.name 
                || 'Unknown';
        }
    }
        return room;
    }

    async leaveChatRoom(userId: number, roomId: number): Promise<void> {
        await this.roomParticipantRepository.delete({ userId, roomId });
    }

    async inviteUserToChatRoom(
        inviterId: number,
        targetUserId: number,
        roomId: number,
    ): Promise<void> {
        await this.assertRoomMember(inviterId, roomId);
        return this.addParticipantToRoom(targetUserId, roomId);
    }

    async deleteChatRoom(roomId: number, userId: number): Promise<void> {
        const room = await this.chatRoomRepository.findOne({
            where: { id: roomId },
            relations: ['createdBy'],
        });

        if (!room) throw new NotFoundException('Room not found');

        if (room.createdBy.id !== userId) {
            throw new BadRequestException('Only the creator can delete this room');
        }

        await this.chatRoomRepository.delete(roomId);
    }

    async markAsRead(userId: number, roomId: number) {
        await this.roomParticipantRepository.update(
            { userId, roomId },
            { lastReadAt: new Date() },
        );
    }

    async updateChatRoom(
        roomId: number,
        userId: number,
        updateChatRoomDto: UpdateChatRoomDto,
    ): Promise<void> {
        const room = await this.chatRoomRepository.findOne({
            where: { id: roomId },
            relations: ['createdBy'],
        });

        if (!room) throw new NotFoundException('Room not found');

        if (room.createdBy.id !== userId) {
            throw new BadRequestException('Only the creator can update this room');
        }

        // Named explicitly so a DM can never be turned into a group and opened to others.
        const { name, description } = updateChatRoomDto;
        if (name === undefined && description === undefined) {
            throw new BadRequestException('No room fields to update');
        }
        await this.chatRoomRepository.update(roomId, { name, description });
    }

    private async addParticipantToRoom(
        userId: number,
        roomId: number,
    ): Promise<void> {
        const room = await this.chatRoomRepository.findOne({
            where: { id: roomId },
        });
        if (!room) {
            throw new NotFoundException('Chat room not found');
        }
        if (!room.isGroupChat) {
            throw new BadRequestException('Direct message rooms cannot take more participants');
        }

        const existingParticipant = await this.roomParticipantRepository.findOne({
            where: { userId, roomId },
        });
        if (existingParticipant) {
            throw new BadRequestException('User is already in the chat room');
        }

        const newParticipant = this.roomParticipantRepository.create({
            userId: userId,
            roomId: roomId,
            role: 'user',
        });

        await this.roomParticipantRepository.save(newParticipant);
    }


    async findOrCreateDMRoom(userId1: number, userId2: number): Promise<ChatRoom> {
        // Ensure we don't create a DM with yourself
        if (userId1 === userId2) {
            throw new BadRequestException('Cannot create DM with yourself');
        }
        // 1. Find existing DM room between these two users
        const existingRoom = await this.chatRoomRepository
            .createQueryBuilder('room')
            .innerJoin('room.participants', 'p1', 'p1.userId = :userId1', { userId1 })
            .innerJoin('room.participants', 'p2', 'p2.userId = :userId2', { userId2 })
            .where('room.isGroupChat = :isGroup', { isGroup: false })
            .getOne();
        if (existingRoom) {
            return this.getChatRoomById(existingRoom.id, userId1);
        }
        // 2. Create new DM room
        const [user1, user2] = await Promise.all([
            this.userRepository.findOne({ where: { id: userId1 } }),
            this.userRepository.findOne({ where: { id: userId2 } }),
        ]);
        if (!user1 || !user2) {
            throw new NotFoundException('One or both users not found');
        }
        return this.createRoomWithParticipants(
            {
            name: '', // Will auto-generate from usernames
            isGroup: false,
            inviteUserIds: [userId2],
            },
            userId1,
        );
    }

    async removeParticipant(requesterId: number, roomId: number, targetUserId: number): Promise<void> {
        const room = await this.getChatRoomById(roomId);
        const requester = await this.roomParticipantRepository.findOne({
            where: { userId: requesterId, roomId }
        });

        if (!requester) {
            throw new ForbiddenException("You are not a member of this room");
        }

        if (requesterId !== targetUserId && requester.role !== 'admin') {
            throw new ForbiddenException("Only admins can remove other members");
        }

        await this.roomParticipantRepository.delete({ userId: targetUserId, roomId });
    }

    async updateParticipantRole(
        requesterId: number, 
        roomId: number, 
        targetUserId: number,
        role: 'admin' | 'user'
    ): Promise<void> {
        const requester = await this.roomParticipantRepository.findOne({
            where: { userId: requesterId, roomId }
        });

        if (requester?.role !== 'admin') {
            throw new ForbiddenException('Only admin can manage roles');
        }

        await this.roomParticipantRepository.update(
            { userId: targetUserId, roomId },
            { role }
        );
    }
}

