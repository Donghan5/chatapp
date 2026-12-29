import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { socket, initSocketAuth } from "../../../lib/socket";
import {
    applyChangeToRooms,
    applyIncomingMessageToRooms,
    applyMessageChange,
    markIdsAsRead,
    markSentAsDelivered,
    mergeMessages,
} from "../lib/messages";
import type { SyncMode } from "../lib/roomSync";
import type { ChatRoom, Message, MessageChange } from "../types";

// Each room selection opens a new view so late async results never land in another room.
export interface RoomView {
    roomId: string | null;
    seq: number;
}

interface SocketSyncParams {
    viewRef: MutableRefObject<RoomView>;
    activeRoomId: string | null;
    syncRoom: (view: RoomView, mode: SyncMode) => Promise<void>;
    loadRooms: () => Promise<void>;
    setRooms: Dispatch<SetStateAction<ChatRoom[]>>;
    setMessages: Dispatch<SetStateAction<Message[]>>;
    setTypingUsers: Dispatch<SetStateAction<Map<number, string>>>;
}

const updateTypingMap = (
    prev: Map<number, string>,
    userId: number,
    userName: string,
    isTyping: boolean,
): Map<number, string> => {
    const next = new Map(prev);
    if (isTyping) next.set(userId, userName);
    else next.delete(userId);
    return next;
};

const useSocketConnection = () => {
    useEffect(() => {
        initSocketAuth();
        if (!socket.connected) socket.connect();

        const handleConnect = () => console.log("🟢 Connected from socket:", socket.id);
        const handleDisconnect = () => console.log("🔴 Disconnected from socket:", socket.id);
        socket.on("connect", handleConnect);
        socket.on("disconnect", handleDisconnect);

        // Remove only these handlers; other hooks (presence, catch-up) also listen to connect.
        return () => {
            socket.off("connect", handleConnect);
            socket.off("disconnect", handleDisconnect);
        };
    }, []);
};

const useMessageStream = (
    viewRef: MutableRefObject<RoomView>,
    setRooms: Dispatch<SetStateAction<ChatRoom[]>>,
    setMessages: Dispatch<SetStateAction<Message[]>>,
) => {
    useEffect(() => {
        const handleNewMessage = (newMessage: Message) => {
            const currentRoomId = viewRef.current.roomId;
            if (String(newMessage.roomId) === currentRoomId) {
                setMessages((prev) => mergeMessages(prev, [newMessage]));
            }
            setRooms((prev) => applyIncomingMessageToRooms(prev, newMessage, currentRoomId));
        };

        const handleMessageUpdated = (change: MessageChange) => {
            setMessages((prev) => applyMessageChange(prev, change));
            setRooms((prev) => applyChangeToRooms(prev, change));
        };

        socket.on("newMessage", handleNewMessage);
        socket.on("messageUpdated", handleMessageUpdated);
        return () => {
            socket.off("newMessage", handleNewMessage);
            socket.off("messageUpdated", handleMessageUpdated);
        };
    }, [viewRef, setRooms, setMessages]);
};

const useActiveRoomStatusEvents = (
    activeRoomId: string | null,
    loadRooms: () => Promise<void>,
    setMessages: Dispatch<SetStateAction<Message[]>>,
    setTypingUsers: Dispatch<SetStateAction<Map<number, string>>>,
) => {
    useEffect(() => {
        loadRooms();
        const isCurrentRoom = (roomId: string | number) => String(roomId) === String(activeRoomId);

        // The socket stays subscribed to rooms opened earlier.
        const handleUserTyping = (p: { userId: number; userName: string; roomId: number; isTyping: boolean }) => {
            if (isCurrentRoom(p.roomId)) setTypingUsers((prev) => updateTypingMap(prev, p.userId, p.userName, p.isTyping));
        };
        const handleMessagesDelivered = ({ roomId }: { roomId: string; deliveredTo: number }) => {
            if (isCurrentRoom(roomId)) setMessages(markSentAsDelivered);
        };
        const handleMessagesRead = ({ roomId, messageIds }: { roomId: string; messageIds: number[] }) => {
            if (isCurrentRoom(roomId)) setMessages((prev) => markIdsAsRead(prev, messageIds));
        };

        socket.on("userTyping", handleUserTyping);
        socket.on("messagesDelivered", handleMessagesDelivered);
        socket.on("messagesRead", handleMessagesRead);
        return () => {
            socket.off("userTyping", handleUserTyping);
            socket.off("messagesDelivered", handleMessagesDelivered);
            socket.off("messagesRead", handleMessagesRead);
        };
    }, [activeRoomId, loadRooms, setMessages, setTypingUsers]);
};

export const useChatSocketEvents = ({
    viewRef, activeRoomId, syncRoom, loadRooms, setRooms, setMessages, setTypingUsers,
}: SocketSyncParams) => {
    useSocketConnection();
    useMessageStream(viewRef, setRooms, setMessages);
    useActiveRoomStatusEvents(activeRoomId, loadRooms, setMessages, setTypingUsers);

    // Socket.IO room subscriptions do not survive a reconnect; rejoin and fetch missed messages.
    useEffect(() => {
        const handleReconnect = () => {
            const view = viewRef.current;
            syncRoom(view, "catch-up").catch((error) => {
                if (viewRef.current.seq === view.seq) console.error("Failed to catch up missed messages", error);
            });
        };

        socket.on("connect", handleReconnect);
        return () => {
            socket.off("connect", handleReconnect);
        };
    }, [syncRoom, viewRef]);
};
