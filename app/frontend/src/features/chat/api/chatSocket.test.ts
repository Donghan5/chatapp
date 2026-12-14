import { beforeEach, describe, expect, it, vi } from "vitest";
import { joinRoomWithAck, sendMessageWithAck, SendMessageError } from "./chatSocket";

// vi.mock is hoisted above the imports; vi.hoisted makes the mock reachable from it.
const { emitWithAck } = vi.hoisted(() => ({ emitWithAck: vi.fn() }));
vi.mock("../../../lib/socket", () => ({
    socket: { timeout: () => ({ emitWithAck }) },
}));

const payload = { roomId: 10, content: "hi", clientMessageId: "0f8fad5b-d9cb-469f-a165-70867728950e" };
const saved = { id: "100", roomId: "10", content: "hi" };

describe("sendMessageWithAck", () => {
    beforeEach(() => {
        emitWithAck.mockReset();
    });

    it("retries a timed-out send with the same clientMessageId", async () => {
        emitWithAck
            .mockRejectedValueOnce(new Error("operation has timed out"))
            .mockResolvedValueOnce({ ok: true, message: saved });

        await expect(sendMessageWithAck(payload)).resolves.toEqual(saved);
        expect(emitWithAck).toHaveBeenCalledTimes(2);
        expect(emitWithAck.mock.calls.every(([, sent]) => sent.clientMessageId === payload.clientMessageId)).toBe(true);
    });

    it("retries a retryable server failure", async () => {
        emitWithAck
            .mockResolvedValueOnce({ ok: false, error: "Failed to send message", retryable: true })
            .mockResolvedValueOnce({ ok: true, message: saved });

        await expect(sendMessageWithAck(payload)).resolves.toEqual(saved);
    });

    it("does not retry a rejection and marks it not retryable", async () => {
        emitWithAck.mockResolvedValue({ ok: false, error: "You are not a member of this room", retryable: false });

        const error = await sendMessageWithAck(payload).catch((e) => e);
        expect(error).toBeInstanceOf(SendMessageError);
        expect(error.retryable).toBe(false);
        expect(emitWithAck).toHaveBeenCalledTimes(1);
    });

    it("gives up after three unconfirmed attempts with a retryable error", async () => {
        emitWithAck.mockRejectedValue(new Error("operation has timed out"));

        const error = await sendMessageWithAck(payload).catch((e) => e);
        expect(error).toBeInstanceOf(SendMessageError);
        expect(error.retryable).toBe(true);
        expect(emitWithAck).toHaveBeenCalledTimes(3);
    });
});

describe("joinRoomWithAck", () => {
    beforeEach(() => {
        emitWithAck.mockReset();
    });

    it("resolves when the server confirms the subscription", async () => {
        emitWithAck.mockResolvedValue({ ok: true, roomId: 10 });
        await expect(joinRoomWithAck(10)).resolves.toBeUndefined();
        expect(emitWithAck).toHaveBeenCalledWith("joinRoom", 10);
    });

    it("rejects with the server's error", async () => {
        emitWithAck.mockResolvedValue({ ok: false, error: "You are not a member of this room" });
        await expect(joinRoomWithAck(10)).rejects.toThrow("You are not a member of this room");
    });
});
