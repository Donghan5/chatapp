import { describe, expect, it } from "vitest";
import { createClientMessageId, latestMessageId, mergeMessages } from "./messages";
import type { Message } from "../types";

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
