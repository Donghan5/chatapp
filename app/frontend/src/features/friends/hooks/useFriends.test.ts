import { afterEach, describe, expect, it, vi } from "vitest";
import { friendsApi, FriendStatus } from "../api/friendsApi";
import { createFriendActions } from "./useFriends";

describe("createFriendActions stale response handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([404, 409])("reloads when acceptRequest receives %i", async (status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(friendsApi, "respondToRequest").mockRejectedValue({
      response: { status },
    });
    const reload = vi.fn().mockResolvedValue(undefined);
    const actions = createFriendActions(reload, vi.fn(), vi.fn());

    await actions.acceptRequest(10);

    expect(friendsApi.respondToRequest).toHaveBeenCalledWith(10, FriendStatus.ACCEPTED);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([404, 409])("reloads when rejectRequest receives %i", async (status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(friendsApi, "respondToRequest").mockRejectedValue({
      response: { status },
    });
    const reload = vi.fn().mockResolvedValue(undefined);
    const setReceived = vi.fn();
    const actions = createFriendActions(reload, setReceived, vi.fn());

    await actions.rejectRequest(10);

    expect(friendsApi.respondToRequest).toHaveBeenCalledWith(10, FriendStatus.REJECTED);
    expect(setReceived).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when respondToRequest fails with 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(friendsApi, "respondToRequest").mockRejectedValue({
      response: { status: 500 },
    });
    const reload = vi.fn().mockResolvedValue(undefined);
    const actions = createFriendActions(reload, vi.fn(), vi.fn());

    await actions.acceptRequest(10);

    expect(reload).not.toHaveBeenCalled();
  });
});
