import { describe, expect, it } from "vitest";
import {
    applyChangeToRooms,
    applyIncomingMessageToRooms,
    applyMessageChange,
    applyOwnReaction,
    createClientMessageId,
    latestMessageId,
    markIdsAsRead,
    markSentAsDelivered,
    mergeMessages,
    patchMessage,
    summarizeReactions,
} from "./messages";
import type { ChatRoom, Message } from "../types";

const message = (id: number | string) => ({ id, roomId: "10", content: `m${id}` }) as unknown as Message;

describe("mergeMessages", () => {
    it("drops messages already present by id, even when ids differ in type", () => {
        const current = [message(1), message(2)];
        expect(mergeMessages(current, [message("2"), message(3)])).toEqual([message(1), message(2), message(3)]);
    });

    it("returns the same array when nothing is new", () => {
        const current = [message(1)];
        expect(mergeMessages(current, [message(1)])).toBe(current);
    });
});

describe("latestMessageId", () => {
    it("returns the largest numeric id, or null when empty", () => {
        expect(latestMessageId([message(3), message(10), message(7)])).toBe(10);
        expect(latestMessageId([])).toBeNull();
    });
});

describe("createClientMessageId", () => {
    it("creates distinct v4 UUIDs", () => {
        const id = createClientMessageId();
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(createClientMessageId()).not.toBe(id);
    });
});

describe("applyMessageChange", () => {
    const reactions = [{ id: 1, emoji: "👍", userId: 2 }];

    it("updates content and reactions of the matching message and keeps its delivery status", () => {
        const current: Message[] = [message(1), { ...message("2"), status: "read" }];
        const change = { id: 2, roomId: 10, content: "edited", deleted: false, reactions };
        expect(applyMessageChange(current, change)).toEqual([
            message(1),
            { ...message("2"), content: "edited", reactions, status: "read" },
        ]);
    });

    it("marks a deleted message and drops its content", () => {
        const change = { id: 1, roomId: 10, content: "", deleted: true, reactions: [] };
        expect(applyMessageChange([message(1)], change)[0]).toMatchObject({ content: "", status: "deleted" });
    });
});

describe("applyOwnReaction", () => {
    const mine = { id: 1, emoji: "👍", userId: 1 };
    const theirs = { id: 2, emoji: "👍", userId: 2 };

    it("does not duplicate a reaction the live event already added", () => {
        const current = [{ ...message(5), reactions: [theirs, mine] }];
        expect(applyOwnReaction(current, "5", "👍", 1, mine)[0].reactions).toEqual([theirs, mine]);
    });

    it("removes only the user's own reaction", () => {
        const current = [{ ...message(5), reactions: [mine, theirs] }];
        expect(applyOwnReaction(current, "5", "👍", 1, null)[0].reactions).toEqual([theirs]);
    });
});

describe("applyChangeToRooms", () => {
    const room = (id: string, lastMessageId?: string) =>
        ({ id, lastMessage: "old", lastMessageId }) as unknown as ChatRoom;

    it("updates only the room whose latest message changed", () => {
        const rooms = [room("10", "5"), room("11", "4"), room("12")];
        const change = { id: 5, roomId: 10, content: "", deleted: true, reactions: [] };
        expect(applyChangeToRooms(rooms, change).map((r) => r.lastMessage)).toEqual(["Message deleted", "old", "old"]);
    });
});

describe("summarizeReactions", () => {
    it("counts per emoji in first-use order and flags the user's own", () => {
        const reactions = [
            { id: 3, emoji: "👍", userId: 1 },
            { id: 1, emoji: "😂", userId: 2 },
            { id: 2, emoji: "👍", userId: 2 },
        ];
        expect(summarizeReactions(reactions, 1)).toEqual([
            { emoji: "😂", count: 1, isMine: false },
            { emoji: "👍", count: 2, isMine: true },
        ]);
    });
});

describe("patchMessage", () => {
    it("updates only the matching message by id", () => {
        const result = patchMessage("2", { content: "updated" })([message(1), message(2)]);
        expect(result).toEqual([message(1), { ...message(2), content: "updated" }]);
    });
});

describe("applyIncomingMessageToRooms", () => {
    const room = (id: string, unreadCount: number) =>
        ({ id, lastMessage: "old", lastMessageId: "1", unreadCount }) as unknown as ChatRoom;

    it("increments unreadCount for inactive rooms and resets to 0 for the active room", () => {
        const incoming = { id: 9, roomId: "10", content: "hi" } as unknown as Message;
        const inactive = applyIncomingMessageToRooms([room("10", 2), room("11", 1)], incoming, "11");
        expect(inactive[0]).toMatchObject({ lastMessage: "hi", lastMessageId: "9", unreadCount: 3 });
        expect(inactive[1]).toMatchObject({ lastMessage: "old", unreadCount: 1 });

        const active = applyIncomingMessageToRooms([room("10", 2)], incoming, "10");
        expect(active[0]).toMatchObject({ lastMessage: "hi", lastMessageId: "9", unreadCount: 0 });
    });
});

describe("markSentAsDelivered and markIdsAsRead", () => {
    it("transitions only sent messages to delivered", () => {
        const msgs = [
            { ...message(1), status: "sent" },
            { ...message(2), status: "read" },
            { ...message(3), status: "deleted" },
        ] as Message[];
        expect(markSentAsDelivered(msgs).map((m) => m.status)).toEqual(["delivered", "read", "deleted"]);
    });

    it("marks matching non-deleted messages as read", () => {
        const msgs = [
            { ...message(1), status: "delivered" },
            { ...message(2), status: "deleted" },
            { ...message(3), status: "sent" },
        ] as Message[];
        expect(markIdsAsRead(msgs, [1, 2]).map((m) => m.status)).toEqual(["read", "deleted", "sent"]);
    });
});
