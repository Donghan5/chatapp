import type { Message } from "../types";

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
