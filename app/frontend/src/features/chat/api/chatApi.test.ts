import { beforeEach, describe, expect, it, vi } from "vitest";
import { chatApi } from "./chatApi";

// Pins the HTTP routes these calls use to the ones ChatRoomsController exposes.
const { client } = vi.hoisted(() => ({
    client: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        patch: vi.fn(),
        delete: vi.fn(),
    },
}));
vi.mock("../../../lib/axios", () => ({ client }));

describe("chatApi room routes", () => {
    beforeEach(() => {
        Object.values(client).forEach((fn) => fn.mockReset().mockResolvedValue({ data: {} }));
    });

    it("starts a DM through POST /chat-rooms/dm", async () => {
        client.post.mockResolvedValueOnce({ data: { id: 20 } });

        await expect(chatApi.createOrGetDM(2)).resolves.toEqual({ id: 20 });
        expect(client.post).toHaveBeenCalledWith("/chat-rooms/dm", { targetUserId: 2 });
    });

    it("creates rooms from the create dialog as groups", async () => {
        await chatApi.createRoom("team", true, [2, 3]);
        expect(client.post).toHaveBeenCalledWith("/chat-rooms", {
            name: "team",
            isGroup: true,
            inviteUserIds: [2, 3],
        });
    });

    it("adds members through the invite route", async () => {
        await chatApi.inviteUser("10", 3);
        expect(client.post).toHaveBeenCalledWith("/chat-rooms/10/invite", { targetUserId: 3 });
    });

    it("renames a room with PATCH, the method the backend accepts", async () => {
        await chatApi.updateRoomName("10", "renamed");
        expect(client.patch).toHaveBeenCalledWith("/chat-rooms/10", { name: "renamed" });
        expect(client.put).not.toHaveBeenCalled();
    });
});
