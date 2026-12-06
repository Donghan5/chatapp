import { describe, expect, it, vi } from "vitest";
import { syncRoom, type RoomSyncDeps } from "./roomSync";
import type { Message } from "../types";

const message = (id: number) => ({ id: String(id), roomId: "10", content: `m${id}` }) as Message;

const createDeps = (overrides: Partial<RoomSyncDeps> = {}) => {
    const calls: string[] = [];
    const deps: RoomSyncDeps = {
        joinRoom: vi.fn(async () => void calls.push("join")),
        fetchLatest: vi.fn(async () => {
            calls.push("fetchLatest");
            return { data: [message(1), message(2)], nextCursor: 1 };
        }),
        fetchAfter: vi.fn(async () => {
            calls.push("fetchAfter");
            return { data: [], hasMore: false };
        }),
        isCurrent: vi.fn(() => true),
        knownLatestMessageId: vi.fn(() => null),
        applyLatestPage: vi.fn(),
        applyNewerMessages: vi.fn(),
        onJoinFailed: vi.fn(),
        ...overrides,
    };
    return { deps, calls };
};

describe("syncRoom", () => {
    it("fetches history only after the room subscription is acknowledged", async () => {
        const { deps, calls } = createDeps();

        await syncRoom("10", "initial", deps);

        expect(calls).toEqual(["join", "fetchLatest"]);
        expect(deps.joinRoom).toHaveBeenCalledWith(10);
        expect(deps.applyLatestPage).toHaveBeenCalledWith({ data: [message(1), message(2)], nextCursor: 1 });
    });

    it("loads the latest page on catch-up when nothing is loaded yet", async () => {
        const { deps } = createDeps();

        await syncRoom("10", "catch-up", deps);

        expect(deps.fetchLatest).toHaveBeenCalledWith("10");
        expect(deps.fetchAfter).not.toHaveBeenCalled();
    });

    it("pages through everything newer than the last known message on catch-up", async () => {
        const fetchAfter = vi
            .fn()
            .mockResolvedValueOnce({ data: [message(6), message(7)], hasMore: true })
            .mockResolvedValueOnce({ data: [message(8)], hasMore: false });
        const { deps } = createDeps({ knownLatestMessageId: () => 5, fetchAfter });

        await syncRoom("10", "catch-up", deps);

        expect(fetchAfter.mock.calls).toEqual([["10", 5], ["10", 7]]);
        expect(deps.applyNewerMessages).toHaveBeenNthCalledWith(1, [message(6), message(7)]);
        expect(deps.applyNewerMessages).toHaveBeenNthCalledWith(2, [message(8)]);
        expect(deps.fetchLatest).not.toHaveBeenCalled();
    });

    it("ignores the initial history mode's local cursor even if live messages already arrived", async () => {
        const { deps } = createDeps({ knownLatestMessageId: () => 99 });

        await syncRoom("10", "initial", deps);

        expect(deps.fetchLatest).toHaveBeenCalled();
        expect(deps.fetchAfter).not.toHaveBeenCalled();
    });

    it("drops results when another room was opened while joining", async () => {
        const { deps } = createDeps({ isCurrent: vi.fn(() => false) });

        await syncRoom("10", "initial", deps);

        expect(deps.fetchLatest).not.toHaveBeenCalled();
        expect(deps.applyLatestPage).not.toHaveBeenCalled();
    });

    it("drops a history response that returns after the user switched rooms", async () => {
        const isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
        const { deps } = createDeps({ isCurrent });

        await syncRoom("10", "initial", deps);

        expect(deps.fetchLatest).toHaveBeenCalled();
        expect(deps.applyLatestPage).not.toHaveBeenCalled();
    });

    it("stops catching up when the view changes mid-way", async () => {
        const isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
        const fetchAfter = vi.fn().mockResolvedValue({ data: [message(6)], hasMore: true });
        const { deps } = createDeps({ isCurrent, fetchAfter, knownLatestMessageId: () => 5 });

        await syncRoom("10", "catch-up", deps);

        expect(fetchAfter).toHaveBeenCalledTimes(1);
        expect(deps.applyNewerMessages).not.toHaveBeenCalled();
    });

    it("still loads history when the subscription fails, and reports it", async () => {
        const error = new Error("timeout");
        const { deps } = createDeps({ joinRoom: vi.fn().mockRejectedValue(error) });

        await syncRoom("10", "initial", deps);

        expect(deps.onJoinFailed).toHaveBeenCalledWith(error);
        expect(deps.applyLatestPage).toHaveBeenCalled();
    });
});
