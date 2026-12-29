import { useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { chatApi } from "../api/chatApi";
import { sendMessageWithAck, SendMessageError } from "../api/chatSocket";
import { applyOwnReaction, createClientMessageId, mergeMessages, patchMessage } from "../lib/messages";
import type { Message } from "../types";
import type { RoomView } from "./useChatSocketEvents";

// Keeps clientMessageId so "send again" reuses the same key for server deduplication.
export interface FailedSend {
    clientMessageId: string;
    roomId: string;
    content: string;
    error: string;
    retryable: boolean;
}

interface MessageActionsParams {
    activeRoomId: string | null;
    viewRef: MutableRefObject<RoomView>;
    setMessages: Dispatch<SetStateAction<Message[]>>;
}

const toSendError = (error: unknown): SendMessageError =>
    error instanceof SendMessageError ? error : new SendMessageError("Failed to send message.", true);

const runViewScopedMutation = async (
    viewRef: MutableRefObject<RoomView>,
    setMessages: Dispatch<SetStateAction<Message[]>>,
    setActionError: Dispatch<SetStateAction<string | null>>,
    request: () => Promise<(messages: Message[]) => Message[]>,
    failure: string,
): Promise<boolean> => {
    const view = viewRef.current;
    setActionError(null);
    try {
        const applyResult = await request();
        if (viewRef.current.seq === view.seq) setMessages(applyResult);
        return true;
    } catch (error) {
        console.error(failure, error);
        if (viewRef.current.seq === view.seq) setActionError(failure);
        return false;
    }
};

const useMessageDelivery = ({ activeRoomId, viewRef, setMessages }: MessageActionsParams) => {
    const [failedSends, setFailedSends] = useState<FailedSend[]>([]);

    const deliverMessage = async (request: Pick<FailedSend, "clientMessageId" | "roomId" | "content">) => {
        setFailedSends((prev) => prev.filter((item) => item.clientMessageId !== request.clientMessageId));
        try {
            const saved = await sendMessageWithAck({
                roomId: Number(request.roomId),
                content: request.content,
                clientMessageId: request.clientMessageId,
            });
            if (String(saved.roomId) === viewRef.current.roomId) {
                setMessages((prev) => mergeMessages(prev, [saved]));
            }
        } catch (error) {
            console.error("[sendMessage]", error);
            const sendError = toSendError(error);
            setFailedSends((prev) => [...prev, { ...request, error: sendError.message, retryable: sendError.retryable }]);
        }
    };

    const sendMessage = async (text: string) => {
        if (activeRoomId) await deliverMessage({ roomId: String(activeRoomId), content: text, clientMessageId: createClientMessageId() });
    };

    const retryFailedSend = (clientMessageId: string) => {
        const failed = failedSends.find((item) => item.clientMessageId === clientMessageId);
        if (failed?.retryable) void deliverMessage(failed);
    };

    const dismissFailedSend = (clientMessageId: string) =>
        setFailedSends((prev) => prev.filter((item) => item.clientMessageId !== clientMessageId));

    return {
        failedSends: failedSends.filter((item) => item.roomId === String(activeRoomId)),
        sendMessage, retryFailedSend, dismissFailedSend,
    };
};

const useMessageMutations = (
    viewRef: MutableRefObject<RoomView>,
    setMessages: Dispatch<SetStateAction<Message[]>>,
) => {
    const [actionError, setActionError] = useState<string | null>(null);
    const run = (request: () => Promise<(messages: Message[]) => Message[]>, failure: string) =>
        runViewScopedMutation(viewRef, setMessages, setActionError, request, failure);

    return {
        actionError,
        clearActionError: () => setActionError(null),
        editMessage: (messageId: string, content: string) =>
            run(async () => {
                const saved = await chatApi.editMessage(messageId, content);
                return patchMessage(messageId, { content: saved.content });
            }, "Could not edit the message. Try again."),
        deleteMessage: (messageId: string) =>
            run(async () => {
                await chatApi.deleteMessage(messageId);
                return patchMessage(messageId, { content: "", status: "deleted" });
            }, "Could not delete the message. Try again."),
        toggleReaction: (messageId: string, emoji: string, userId: number) =>
            run(async () => {
                const added = await chatApi.toggleReaction(messageId, emoji);
                return (current) => applyOwnReaction(current, messageId, emoji, userId, added);
            }, "Could not update the reaction. Try again."),
    };
};

export const useMessageActions = (params: MessageActionsParams) => ({
    ...useMessageDelivery(params),
    ...useMessageMutations(params.viewRef, params.setMessages),
});
