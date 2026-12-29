import type { ChatRoom, Message, MessageChange, MessageStatus, Reaction } from "../types";

// crypto.randomUUID only exists in secure contexts; the k8s deployment serves plain HTTP,
// so build a v4 UUID from getRandomValues, which is available everywhere.
export const createClientMessageId = (): string => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

// The sender receives its own message twice (ack and room broadcast), and catch-up
// can overlap with live events, so messages are merged by their persisted id.
export const mergeMessages = (current: Message[], incoming: Message[]): Message[] => {
    const knownIds = new Set(current.map((message) => String(message.id)));
    const additions = incoming.filter((message) => {
        const id = String(message.id);
        if (knownIds.has(id)) return false;
        knownIds.add(id);
        return true;
    });
    return additions.length === 0 ? current : [...current, ...additions];
};

export const latestMessageId = (messages: Message[]): number | null => {
    const ids = messages.map((message) => Number(message.id)).filter(Number.isFinite);
    return ids.length === 0 ? null : Math.max(...ids);
};

export const applyMessageChange = (messages: Message[], change: MessageChange): Message[] =>
    messages.map((message) => {
        if (String(message.id) !== String(change.id)) return message;
        return {
            ...message,
            content: change.content,
            reactions: change.reactions,
            status: change.deleted ? "deleted" : message.status,
        };
    });

// The user's own toggle, applied from the HTTP response. The messageUpdated event may
// already have been applied, so this must not add the same reaction twice.
export const applyOwnReaction = (
    messages: Message[],
    messageId: string,
    emoji: string,
    userId: number,
    added: Reaction | null,
): Message[] =>
    messages.map((message) => {
        if (String(message.id) !== String(messageId)) return message;
        const others = (message.reactions ?? []).filter(
            (reaction) => reaction.emoji !== emoji || Number(reaction.userId) !== userId,
        );
        return { ...message, reactions: added ? [...others, added] : others };
    });

// Keeps the room list from still showing the old text of an edited or deleted message.
export const applyChangeToRooms = (rooms: ChatRoom[], change: MessageChange): ChatRoom[] =>
    rooms.map((room) =>
        room.lastMessageId !== undefined && String(room.lastMessageId) === String(change.id)
            ? { ...room, lastMessage: change.deleted ? "Message deleted" : change.content }
            : room,
    );

export interface ReactionSummary {
    emoji: string;
    count: number;
    isMine: boolean;
}

// One entry per emoji, in the order each was first used.
export const summarizeReactions = (reactions: Reaction[], currentUserId: number): ReactionSummary[] => {
    const summaries = new Map<string, ReactionSummary>();
    [...reactions].sort((a, b) => a.id - b.id).forEach(({ emoji, userId }) => {
        const summary = summaries.get(emoji) ?? { emoji, count: 0, isMine: false };
        summary.count += 1;
        summary.isMine = summary.isMine || Number(userId) === currentUserId;
        summaries.set(emoji, summary);
    });
    return Array.from(summaries.values());
};

export const patchMessage = (messageId: string, patch: Partial<Message>) => (current: Message[]): Message[] =>
    current.map((message) => (String(message.id) === String(messageId) ? { ...message, ...patch } : message));

export const applyIncomingMessageToRooms = (
    rooms: ChatRoom[],
    newMessage: Message,
    currentRoomId: string | null,
): ChatRoom[] =>
    rooms.map((room) =>
        String(room.id) === String(newMessage.roomId)
            ? {
                ...room,
                lastMessage: newMessage.content,
                lastMessageId: String(newMessage.id),
                unreadCount: String(room.id) === currentRoomId ? 0 : room.unreadCount + 1,
            }
            : room,
    );

export const markSentAsDelivered = (messages: Message[]): Message[] =>
    messages.map((msg) => (msg.status === "sent" ? { ...msg, status: "delivered" as MessageStatus } : msg));

export const markIdsAsRead = (messages: Message[], messageIds: number[]): Message[] =>
    messages.map((msg) =>
        messageIds.includes(Number(msg.id)) && msg.status !== "deleted"
            ? { ...msg, status: "read" as MessageStatus }
            : msg,
    );
