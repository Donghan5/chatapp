import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { socket } from "../../../lib/socket";

export interface PresenceSocket {
  connected: boolean;
  on: (event: string, listener: (...args: any[]) => void) => unknown;
  off: (event: string, listener: (...args: any[]) => void) => unknown;
  emit: (event: string, payload: unknown, ack: (users: number[]) => void) => unknown;
}

export const applyUserStatus = (
  prev: Set<number>,
  userId: number,
  status: "online" | "offline",
): Set<number> => {
  const next = new Set(prev);
  if (status === "online") next.add(userId);
  else next.delete(userId);
  return next;
};

export const subscribePresence = (
  targetSocket: PresenceSocket,
  setOnlineUsers: Dispatch<SetStateAction<Set<number>>>,
): (() => void) => {
  const handleUserStatus = ({ userId, status }: { userId: number; status: "online" | "offline" }) => {
    setOnlineUsers((prev) => applyUserStatus(prev, userId, status));
  };

  const requestOnlineUsers = () => {
    targetSocket.emit("getOnlineUsers", null, (users: number[]) => setOnlineUsers(new Set(users)));
  };

  targetSocket.on("userStatus", handleUserStatus);
  targetSocket.on("connect", requestOnlineUsers);
  if (targetSocket.connected) requestOnlineUsers();

  // Remove only these handlers so other hooks' connect listeners remain intact.
  return () => {
    targetSocket.off("userStatus", handleUserStatus);
    targetSocket.off("connect", requestOnlineUsers);
  };
};

export const usePresence = () => {
  const [onlineUsers, setOnlineUsers] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!socket) return;
    return subscribePresence(socket, setOnlineUsers);
  }, []);

  return { onlineUsers, isUserOnline: (userId: number) => onlineUsers.has(userId) };
};
