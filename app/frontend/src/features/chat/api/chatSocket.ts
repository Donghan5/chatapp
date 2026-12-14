import { socket } from "../../../lib/socket";
import type { Message } from "../types";

type SendMessageAck =
    | { ok: true; message: Message }
    | { ok: false; error: string; retryable: boolean };

type JoinRoomAck = { ok: true; roomId: number } | { ok: false; error: string };

// retryable: the outcome is unknown or the server failed to save, so sending again with
// the same clientMessageId is safe. Rejections (validation, membership) are not retryable.
export class SendMessageError extends Error {
    constructor(message: string, readonly retryable: boolean) {
        super(message);
    }
}

const ACK_TIMEOUT_MS = 5000;
const MAX_ATTEMPTS = 3;

// Resolves once the server has subscribed this socket to the room. Fetching history only
// after this point leaves no gap: anything stored later arrives as a live event.
export const joinRoomWithAck = async (roomId: number): Promise<void> => {
    const ack: JoinRoomAck = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("joinRoom", roomId);
    if (!ack.ok) throw new Error(ack.error);
};

// Resends with the same clientMessageId when the ack times out or the server reports
// a retryable failure; the server deduplicates on that id, so a retry never doubles a message.
export const sendMessageWithAck = async (payload: {
    roomId: number;
    content: string;
    clientMessageId: string;
}): Promise<Message> => {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        let ack: SendMessageAck;
        try {
            ack = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("sendMessage", payload);
        } catch {
            continue; // ack timeout
        }

        if (ack.ok) return ack.message;
        if (!ack.retryable) throw new SendMessageError(ack.error, false);
    }
    throw new SendMessageError("Message could not be confirmed. Check your connection and send it again.", true);
};
