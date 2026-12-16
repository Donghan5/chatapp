import { beforeEach, describe, expect, it, vi } from "vitest";

const { fakeSocket } = vi.hoisted(() => {
    vi.stubGlobal("window", { location: { origin: "http://localhost" } });
    return { fakeSocket: { auth: {} as object, disconnect: vi.fn() } };
});
vi.mock("socket.io-client", () => ({ io: () => fakeSocket }));

import { closeSocketSession, initSocketAuth } from "./socket";

describe("closeSocketSession", () => {
    beforeEach(() => vi.stubGlobal("localStorage", { getItem: () => "token-a" }));

    it("disconnects and forgets the previous user's token", () => {
        initSocketAuth();
        expect(fakeSocket.auth).toEqual({ token: "token-a" });

        closeSocketSession();

        expect(fakeSocket.disconnect).toHaveBeenCalledOnce();
        expect(fakeSocket.auth).toEqual({});
    });
});
