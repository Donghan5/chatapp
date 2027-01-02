import { useState, useEffect, useCallback, type Dispatch, type SetStateAction } from "react";
import { friendsApi, FriendStatus, FriendRequest } from "../api/friendsApi";
import { User } from "@chatapp/common-types";

const isStaleFriendRequestError = (error: unknown): boolean => {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return status === 404 || status === 409;
};

const runFriendAction = async (
  action: () => Promise<void>,
  errorMessage: string,
  options?: { rethrow?: boolean; onStale?: () => Promise<void> },
) => {
  try {
    await action();
  } catch (error) {
    console.error(errorMessage, error);
    if (options?.onStale && isStaleFriendRequestError(error)) {
      await options.onStale();
    }
    if (options?.rethrow) throw error;
  }
};

export const createFriendActions = (
  reload: () => Promise<void>,
  setReceivedRequests: Dispatch<SetStateAction<FriendRequest[]>>,
  setSentRequests: Dispatch<SetStateAction<FriendRequest[]>>,
) => ({
  sendFriendRequest: (userId: number) =>
    runFriendAction(async () => {
      await friendsApi.sendRequest(userId);
      await reload();
    }, "Failed to send friend request", { rethrow: true }),
  acceptRequest: (requestId: number) =>
    runFriendAction(async () => {
      await friendsApi.respondToRequest(requestId, FriendStatus.ACCEPTED);
      await reload();
    }, "Failed to accept request", { onStale: reload }),
  rejectRequest: (requestId: number) =>
    runFriendAction(async () => {
      await friendsApi.respondToRequest(requestId, FriendStatus.REJECTED);
      setReceivedRequests((prev) => prev.filter((r) => r.id !== requestId));
    }, "Failed to reject request", { onStale: reload }),
  cancelRequest: (requestId: number) =>
    runFriendAction(async () => {
      await friendsApi.removeFriend(requestId);
      setSentRequests((prev) => prev.filter((r) => r.id !== requestId));
    }, "Failed to cancel request"),
  deleteFriendship: (friendshipId: number) =>
    runFriendAction(async () => {
      await friendsApi.removeFriend(friendshipId);
      await reload();
    }, "Failed to remove friend"),
});

export const useFriends = () => {
  const [friends, setFriends] = useState<User[]>([]);
  const [receivedRequests, setReceivedRequests] = useState<FriendRequest[]>([]);
  const [sentRequests, setSentRequests] = useState<FriendRequest[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const loadFriendsData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [friendsList, received, sent] = await Promise.all([
        friendsApi.getFriends(),
        friendsApi.getReceivedRequests(),
        friendsApi.getSentRequests(),
      ]);
      setFriends(friendsList);
      setReceivedRequests(received);
      setSentRequests(sent);
    } catch (error) {
      console.error("Failed to load friends data", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFriendsData();
  }, [loadFriendsData]);

  return {
    friends,
    receivedRequests,
    sentRequests,
    isLoading,
    refreshFriends: loadFriendsData,
    ...createFriendActions(loadFriendsData, setReceivedRequests, setSentRequests),
  };
};
