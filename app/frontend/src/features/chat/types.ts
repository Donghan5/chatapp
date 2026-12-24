import { User } from "@chatapp/common-types";

export type MessageStatus = 'sent' | 'delivered' | 'read' | 'deleted';

export interface Reaction {
	id: number;
	emoji: string;
	userId: number;
}
export interface RoomParticipant {
    userId: number;
    roomId: number;
    role: 'admin' | 'user';
    user: User;
}
export interface ChatRoom {
	id: string;
	name: string;
	avatarUrl?: string;
	lastMessage?: string;
	// Set together with lastMessage by live events, to follow its edits and deletion.
	lastMessageId?: string;
	unreadCount: number;
	updatedAt: string;
	isGroupChat: boolean;
	participants?: RoomParticipant[];
	createdBy?: User;
}

export interface Message {
	id: string;
	senderId: string;
	content: string;
	createdAt: string;
	roomId: string;
	status?: MessageStatus;
	fileUrl?: string;
	fileName?: string;
	fileType?: string;
	reactions?: Reaction[];
	clientMessageId?: string;
}

// Payload of the messageUpdated event: the state after an edit, deletion or reaction.
export interface MessageChange {
	id: number;
	roomId: number;
	content: string;
	deleted: boolean;
	reactions: Reaction[];
}

export interface SendMessageRequest {
	// POST /api/messages validates roomId as a positive integer; a string is rejected with 400.
	roomId: number;
	content: string;
}