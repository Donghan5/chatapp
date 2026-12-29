import { useState, useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { socket } from "../../../lib/socket";
import { chatApi } from "../api/chatApi";
import { joinRoomWithAck } from "../api/chatSocket";
import { latestMessageId, mergeMessages } from "../lib/messages";
import { syncRoom as runRoomSync, type SyncMode } from "../lib/roomSync";
import type { ChatRoom, Message } from "../types";
import { useChatSocketEvents, type RoomView } from "./useChatSocketEvents";
import { useMessageActions } from "./useMessageActions";

export type { FailedSend } from "./useMessageActions";

interface RoomSyncParams {
    viewRef: MutableRefObject<RoomView>;
    messagesRef: MutableRefObject<Message[]>;
    setMessages: Dispatch<SetStateAction<Message[]>>;
    setNextCursor: Dispatch<SetStateAction<number | null>>;
}

interface RoomOpsParams extends RoomSyncParams {
    nextCursor: number | null;
    syncRoom: (view: RoomView, mode: SyncMode) => Promise<void>;
    setRooms: Dispatch<SetStateAction<ChatRoom[]>>;
    setActiveRoomId: Dispatch<SetStateAction<string | null>>;
    setTypingUsers: Dispatch<SetStateAction<Map<number, string>>>;
    setIsLoading: Dispatch<SetStateAction<boolean>>;
    clearActionError: () => void;
}

const useRoomSync = ({ viewRef, messagesRef, setMessages, setNextCursor }: RoomSyncParams) =>
    useCallback((view: RoomView, mode: SyncMode) => {
        if (!view.roomId) return Promise.resolve();
        return runRoomSync(view.roomId, mode, {
            joinRoom: joinRoomWithAck,
            fetchLatest: chatApi.getMessages,
            fetchAfter: chatApi.getMessagesAfter,
            isCurrent: () => viewRef.current.seq === view.seq,
            knownLatestMessageId: () => latestMessageId(messagesRef.current),
            applyLatestPage: (page) => {
                setMessages((prev) => mergeMessages(page.data || [], prev));
                setNextCursor(page.nextCursor);
            },
            applyNewerMessages: (newer) => setMessages((prev) => mergeMessages(prev, newer)),
            onJoinFailed: (error) => console.warn("[syncRoom] joinRoom failed", error),
        });
    }, [viewRef, messagesRef, setMessages, setNextCursor]);

const createRoomNavigation = ({
    viewRef, messagesRef, syncRoom, setActiveRoomId, setMessages, setNextCursor, setTypingUsers, setIsLoading, clearActionError,
}: RoomOpsParams) => {
    const selectRoom = async (roomId: string) => {
        const view: RoomView = { roomId: String(roomId), seq: viewRef.current.seq + 1 };
        viewRef.current = view;
        messagesRef.current = [];
        setActiveRoomId(roomId);
        setMessages([]);
        setNextCursor(null);
        setTypingUsers(new Map());
        clearActionError();
        setIsLoading(true);
        try {
            await syncRoom(view, "initial");
        } catch (error) {
            if (viewRef.current.seq === view.seq) console.error("[selectRoom] Error:", error);
        } finally {
            if (viewRef.current.seq === view.seq) setIsLoading(false);
        }
    };

    const closeRoom = () => {
        viewRef.current = { roomId: null, seq: viewRef.current.seq + 1 };
        messagesRef.current = [];
        setActiveRoomId(null);
        setMessages([]);
        setNextCursor(null);
        setIsLoading(false);
    };

    return { selectRoom, closeRoom };
};

const useRoomQueries = ({ viewRef, nextCursor, setRooms, setMessages, setNextCursor }: RoomOpsParams) => {
    const loadRooms = useCallback(async () => {
        try {
            setRooms(await chatApi.getRooms());
        } catch (error) {
            console.error("Fail to load chat room", error);
        }
    }, [setRooms]);

    const loadMoreMessages = async () => {
        const view = viewRef.current;
        if (!view.roomId || !nextCursor) return;
        try {
            const response = await chatApi.getMessages(view.roomId, nextCursor);
            if (viewRef.current.seq !== view.seq) return;
            setMessages((prev) => mergeMessages(response.data, prev));
            setNextCursor(response.nextCursor);
        } catch (error) {
            console.error("Failed to load more messages", error);
        }
    };

    const createRoom = async (name: string, inviteUserIds?: number[]) => {
        try {
            const newRoom = await chatApi.createRoom(name, true, inviteUserIds);
            await loadRooms();
            return newRoom;
        } catch (error) {
            console.error("Fail to create chat room", error);
        }
    };

    return { loadRooms, loadMoreMessages, createRoom };
};

export const useChat = () => {
    const [rooms, setRooms] = useState<ChatRoom[]>([]);
    const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
    const [messages, setMessages] = useState<Message[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [typingUsers, setTypingUsers] = useState<Map<number, string>>(new Map());
    const [nextCursor, setNextCursor] = useState<number | null>(null);
    const messagesRef = useRef<Message[]>([]);
    messagesRef.current = messages;
    const viewRef = useRef<RoomView>({ roomId: null, seq: 0 });

    const syncRoom = useRoomSync({ viewRef, messagesRef, setMessages, setNextCursor });
    const actions = useMessageActions({ activeRoomId, viewRef, setMessages });
    const roomParams: RoomOpsParams = {
        viewRef, messagesRef, nextCursor, syncRoom, setRooms, setActiveRoomId,
        setMessages, setNextCursor, setTypingUsers, setIsLoading, clearActionError: actions.clearActionError,
    };
    const { selectRoom, closeRoom } = createRoomNavigation(roomParams);
    const { loadRooms, loadMoreMessages, createRoom } = useRoomQueries(roomParams);

    useChatSocketEvents({ viewRef, activeRoomId, syncRoom, loadRooms, setRooms, setMessages, setTypingUsers });

    const sendTyping = (isTyping: boolean) => {
        if (activeRoomId) socket.emit("typing", { roomId: activeRoomId, isTyping });
    };
    const markMessageAsRead = (messageIds: Array<string | number>) => {
        if (!activeRoomId || messageIds.length === 0) return;
        socket.emit("markAsRead", { roomId: Number(activeRoomId), messageIds: messageIds.map(Number) });
    };

    const { clearActionError: _, ...publicActions } = actions;
    return {
        rooms, messages, activeRoomId, isLoading, typingUsers, hasMore: !nextCursor,
        selectRoom, closeRoom, createRoom, refreshRooms: loadRooms, loadMoreMessages,
        ...publicActions,
        sendTyping, markMessageAsRead,
    };
};
