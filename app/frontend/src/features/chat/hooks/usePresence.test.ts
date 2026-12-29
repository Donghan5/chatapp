import { describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/socket", () => ({ socket: null }));

import { applyUserStatus, subscribePresence, type PresenceSocket } from "./usePresence";

describe("applyUserStatus", () => {
  it("adds online users and removes offline users without mutating previous set", () => {
    const initial = new Set([1]);
    const added = applyUserStatus(initial, 2, "online");
    expect(Array.from(added)).toEqual([1, 2]);
    expect(Array.from(initial)).toEqual([1]);

    const removed = applyUserStatus(added, 1, "offline");
    expect(Array.from(removed)).toEqual([2]);
  });
});

describe("subscribePresence", () => {
  it("removes only its own connect listener on cleanup without clearing other listeners", () => {
    const listeners = new Map<string, Set<(...args: any[]) => void>>();
    const addListener = (event: string, fn: (...args: any[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    };

    const unrelatedConnect = vi.fn();
    addListener("connect", unrelatedConnect);

    const fakeSocket: PresenceSocket = {
      connected: true,
      on: vi.fn((event, fn) => addListener(event, fn)),
      off: vi.fn((event, fn) => {
        if (!fn) listeners.delete(event);
        else listeners.get(event)?.delete(fn);
      }),
      emit: vi.fn((_event, _payload, ack) => ack([10, 20])),
    };

    let state = new Set<number>();
    const setOnlineUsers = (updater: Set<number> | ((prev: Set<number>) => Set<number>)) => {
      state = typeof updater === "function" ? updater(state) : updater;
    };

    const unsubscribe = subscribePresence(fakeSocket, setOnlineUsers);
    expect(Array.from(state)).toEqual([10, 20]);

    unsubscribe();
    expect(listeners.get("connect")?.has(unrelatedConnect)).toBe(true);
    expect(listeners.get("connect")?.size).toBe(1);
    expect(listeners.get("userStatus")?.size).toBe(0);
  });
});
