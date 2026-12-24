import { useState, useEffect, useCallback, useRef } from "react";
import { socket, initSocketAuth } from "../../../lib/socket";
import { chatApi } from "../api/chatApi";
import { joinRoomWithAck, sendMessageWithAck, SendMessageError } from "../api/chatSocket";
import {
    applyChangeToRooms,
    applyMessageChange,
    applyOwnReaction,
    createClientMessageId,
    latestMessageId,
    mergeMessages,
} from "../lib/messages";
import { syncRoom as runRoomSync, type SyncMode } from "../lib/roomSync";
import type { ChatRoom, Message, MessageChange, MessageStatus } from "../types";

// A message whose delivery failed or could not be confirmed. Its text and clientMessageId
// are kept so "send again" reuses the same key and the server can deduplicate it.
export interface FailedSend {
    clientMessageId: string;
    roomId: string;
    content: string;
    error: string;
    retryable: boolean;
}

// Each room selection opens a new view. Async results (history, catch-up, acks) are
// applied only while their view is still current, so a late response for room A never
// lands in room B, and an older request for the same room never overwrites a newer one.
interface RoomView {
    roomId: string | null;
    seq: number;
}

export const useChat = () => {
    const [rooms, setRooms] = useState<ChatRoom[]>([]);
    const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
    const [messages, setMessages] = useState<Message[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [typingUsers, setTypingUsers] = useState<Map<number, string>>(new Map());
    const [nextCursor, setNextCursor] = useState<number | null>(null);
    const [failedSends, setFailedSends] = useState<FailedSend[]>([]);
    const [actionError, setActionError] = useState<string | null>(null);
    const messagesRef = useRef<Message[]>([]);
    messagesRef.current = messages;
    const viewRef = useRef<RoomView>({ roomId: null, seq: 0 });

    const isCurrentView = (view: RoomView) => viewRef.current.seq === view.seq;

    useEffect(() => {
        initSocketAuth();
        if (!socket.connected) {
            socket.connect();
        }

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

    const syncRoom = useCallback((view: RoomView, mode: SyncMode) => {
        if (!view.roomId) return Promise.resolve();
        return runRoomSync(view.roomId, mode, {
            joinRoom: joinRoomWithAck,
            fetchLatest: chatApi.getMessages,
            fetchAfter: chatApi.getMessagesAfter,
            isCurrent: () => viewRef.current.seq === view.seq,
            knownLatestMessageId: () => latestMessageId(messagesRef.current),
            // History first, then live messages that arrived while it was loading.
            applyLatestPage: (page) => {
                setMessages((prev) => mergeMessages(page.data || [], prev));
                setNextCursor(page.nextCursor);
            },
            applyNewerMessages: (newer) => setMessages((prev) => mergeMessages(prev, newer)),
            onJoinFailed: (error) => console.warn("[syncRoom] joinRoom failed", error),
        });
    }, []);

    // Socket.IO room subscriptions do not survive a reconnect, and messages sent while
    // disconnected are never replayed. Rejoin the open room and fetch what was missed.
    useEffect(() => {
        const handleReconnect = () => {
            const view = viewRef.current;
            syncRoom(view, "catch-up").catch((error) => {
                if (isCurrentView(view)) console.error("Failed to catch up missed messages", error);
            });
        };

        socket.on("connect", handleReconnect);
        return () => {
            socket.off("connect", handleReconnect);
        };
    }, [syncRoom]);

    useEffect(() => {
        const handleNewMessage = (newMessage: Message) => {
            const currentRoomId = viewRef.current.roomId;
            if (String(newMessage.roomId) === currentRoomId) {
                setMessages((prev) => mergeMessages(prev, [newMessage]));
            }

            setRooms((prevRooms) =>
                prevRooms.map((room) =>
                    String(room.id) === String(newMessage.roomId)
                        ? {
                            ...room,
                            lastMessage: newMessage.content,
                            lastMessageId: String(newMessage.id),
                            unreadCount:
                                String(room.id) === currentRoomId
                                    ? 0
                                    : room.unreadCount + 1,
                        }
                        : room,
                ),
            );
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
    }, []);

    const loadRooms = useCallback(async () => {
        try {
            const data = await chatApi.getRooms();
            setRooms(data);
        } catch (error) {
            console.error("Fail to load chat room", error);
        }
    }, []);

    const selectRoom = async (roomId: string) => {
        const view: RoomView = { roomId: String(roomId), seq: viewRef.current.seq + 1 };
        viewRef.current = view;
        messagesRef.current = [];
        setActiveRoomId(roomId);
        setMessages([]);
        setNextCursor(null);
        setTypingUsers(new Map());
        setActionError(null);
        setIsLoading(true);

        try {
            await syncRoom(view, "initial");
        } catch (error) {
            if (isCurrentView(view)) console.error("[selectRoom] Error:", error);
        } finally {
            if (isCurrentView(view)) setIsLoading(false);
        }
    };

    // After leaving a room: nothing is open and late results for it are ignored.
    const closeRoom = () => {
        viewRef.current = { roomId: null, seq: viewRef.current.seq + 1 };
        messagesRef.current = [];
        setActiveRoomId(null);
        setMessages([]);
        setNextCursor(null);
        setIsLoading(false);
    };

    const loadMoreMessages = async () => {
        const view = viewRef.current;
        if (!view.roomId || !nextCursor) return;

        try {
            const response = await chatApi.getMessages(view.roomId, nextCursor);
            if (!isCurrentView(view)) return;
            setMessages((prev) => mergeMessages(response.data, prev));
            setNextCursor(response.nextCursor);
        } catch (error) {
            console.error("Failed to load more messages", error);
        }
    };

    const createRoom = async (name: string, inviteUserIds?: number[]) => {
        try {
            // Named rooms from the create dialog are groups; DMs go through createOrGetDM.
            const newRoom = await chatApi.createRoom(name, true, inviteUserIds);
            await loadRooms();
            return newRoom;
        } catch (error) {
            console.error("Fail to create chat room", error);
        }
    };

    const deliverMessage = async (request: Pick<FailedSend, "clientMessageId" | "roomId" | "content">) => {
        setFailedSends((prev) => prev.filter((failed) => failed.clientMessageId !== request.clientMessageId));

        try {
            const savedMessage = await sendMessageWithAck({
                roomId: Number(request.roomId),
                content: request.content,
                clientMessageId: request.clientMessageId,
            });
            // Compare with the room open now, not when sending: the user may have switched.
            if (String(savedMessage.roomId) === viewRef.current.roomId) {
                setMessages((prev) => mergeMessages(prev, [savedMessage]));
            }
        } catch (error) {
            console.error("[sendMessage]", error);
            const sendError = error instanceof SendMessageError
                ? error
                : new SendMessageError("Failed to send message.", true);
            setFailedSends((prev) => [
                ...prev,
                { ...request, error: sendError.message, retryable: sendError.retryable },
            ]);
        }
    };

    const sendMessage = async (text: string) => {
        if (!activeRoomId) return;
        await deliverMessage({ roomId: String(activeRoomId), content: text, clientMessageId: createClientMessageId() });
    };

    // Same clientMessageId as the original attempt, so a message that was in fact
    // stored (only its ack was lost) is not stored twice.
    const retryFailedSend = (clientMessageId: string) => {
        const failed = failedSends.find((item) => item.clientMessageId === clientMessageId);
        if (failed?.retryable) void deliverMessage(failed);
    };

    const dismissFailedSend = (clientMessageId: string) => {
        setFailedSends((prev) => prev.filter((item) => item.clientMessageId !== clientMessageId));
    };

    // Applied from the HTTP response as well as from messageUpdated, so the user sees their
    // own change even when live delivery is down. Resolves false when the request failed.
    const runMessageAction = async (
        request: () => Promise<(messages: Message[]) => Message[]>,
        failure: string,
    ): Promise<boolean> => {
        const view = viewRef.current;
        setActionError(null);
        try {
            const applyResult = await request();
            if (isCurrentView(view)) setMessages(applyResult);
            return true;
        } catch (error) {
            console.error(failure, error);
            if (isCurrentView(view)) setActionError(failure);
            return false;
        }
    };

    const patchMessage = (messageId: string, patch: Partial<Message>) => (current: Message[]) =>
        current.map((message) => (String(message.id) === String(messageId) ? { ...message, ...patch } : message));

    const editMessage = (messageId: string, content: string) =>
        runMessageAction(async () => {
            const saved = await chatApi.editMessage(messageId, content);
            return patchMessage(messageId, { content: saved.content });
        }, "Could not edit the message. Try again.");

    const deleteMessage = (messageId: string) =>
        runMessageAction(async () => {
            await chatApi.deleteMessage(messageId);
            return patchMessage(messageId, { content: "", status: "deleted" });
        }, "Could not delete the message. Try again.");

    const toggleReaction = (messageId: string, emoji: string, userId: number) =>
        runMessageAction(async () => {
            const added = await chatApi.toggleReaction(messageId, emoji);
            return (current) => applyOwnReaction(current, messageId, emoji, userId, added);
        }, "Could not update the reaction. Try again.");

    const sendTyping = (isTyping: boolean) => {
        if (!activeRoomId) return;

        socket.emit('typing', { roomId: activeRoomId, isTyping });
    };

    useEffect(() => {
        loadRooms();

        const handleUserTyping = ({ userId, userName, roomId, isTyping }: {
            userId: number;
            userName: string;
            roomId: number;
            isTyping: boolean;
        }) => {
            // The socket stays subscribed to rooms opened earlier.
            if (String(roomId) !== String(activeRoomId)) return;

            setTypingUsers((prev) => {
                const newMap = new Map(prev);
                if (isTyping) {
                    newMap.set(userId, userName);
                } else {
                    newMap.delete(userId);
                }
                return newMap;
            })
        }

        const handleMessagesDelivered = ({ roomId, deliveredTo }: { roomId: string; deliveredTo: number }) => {
            if (String(roomId) === String(activeRoomId)) {
                setMessages(prev =>
                    prev.map(msg =>
                        msg.status === 'sent' ? { ...msg, status: 'delivered' as MessageStatus } : msg
                    )
                );
            }
        };


        const handleMessagesRead = ({ roomId, messageIds }: { roomId: string; messageIds: number[] }) => {
            if (String(roomId) === String(activeRoomId)) {
                setMessages(prev =>
                    prev.map(msg =>
                        messageIds.includes(Number(msg.id)) && msg.status !== 'deleted' ? { ...msg, status: 'read' as MessageStatus } : msg
                    )
                );
            }
        };

        socket.on('userTyping', handleUserTyping);
        socket.on('messagesDelivered', handleMessagesDelivered);
        socket.on('messagesRead', handleMessagesRead);

        return () => {
            socket.off('userTyping', handleUserTyping);
            socket.off('messagesDelivered', handleMessagesDelivered);
            socket.off('messagesRead', handleMessagesRead);
        }
    }, [activeRoomId]);

    const markMessageAsRead = (messageIds: Array<string | number>) => {
        if (!activeRoomId || messageIds.length === 0) return;

        socket.emit('markAsRead', { roomId: Number(activeRoomId), messageIds: messageIds.map(Number) });
    };

    return { 
        rooms, 
        messages, 
        activeRoomId, 
        selectRoom, 
        sendMessage, 
        failedSends: failedSends.filter((item) => item.roomId === String(activeRoomId)),
        retryFailedSend,
        dismissFailedSend,
        isLoading, 
        createRoom, 
        refreshRooms: loadRooms,
        closeRoom,
        editMessage,
        deleteMessage,
        toggleReaction,
        actionError,
        loadMoreMessages,
        hasMore: !nextCursor,
        sendTyping, 
        typingUsers,
        markMessageAsRead 
    };
};
