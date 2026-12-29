import { useState, useEffect, useCallback, type Dispatch, type SetStateAction } from "react";
import { friendsApi, FriendStatus, FriendRequest } from "../api/friendsApi";
import { User } from "@chatapp/common-types";

const runFriendAction = async (
  action: () => Promise<void>,
  errorMessage: string,
  rethrow = false,
) => {
  try {
    await action();
  } catch (error) {
    console.error(errorMessage, error);
    if (rethrow) throw error;
  }
};

const createFriendActions = (
  reload: () => Promise<void>,
  setReceivedRequests: Dispatch<SetStateAction<FriendRequest[]>>,
  setSentRequests: Dispatch<SetStateAction<FriendRequest[]>>,
) => ({
  sendFriendRequest: (userId: number) =>
    runFriendAction(async () => {
      await friendsApi.sendRequest(userId);
      await reload();
    }, "Failed to send friend request", true),
  acceptRequest: (requestId: number) =>
    runFriendAction(async () => {
      await friendsApi.respondToRequest(requestId, FriendStatus.ACCEPTED);
      await reload();
    }, "Failed to accept request"),
  rejectRequest: (requestId: number) =>
    runFriendAction(async () => {
      await friendsApi.respondToRequest(requestId, FriendStatus.REJECTED);
      setReceivedRequests((prev) => prev.filter((r) => r.id !== requestId));
    }, "Failed to reject request"),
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
