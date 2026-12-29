import { useState } from "react";
import { User } from "@chatapp/common-types";
import { useFriends } from "../hooks/useFriends";
import type { FriendRequest } from "../api/friendsApi";
import { Avatar } from "../../../components/atoms/Avatar";
import { FriendRequestItem } from "./FriendRequestItem";

interface FriendListProps {
  onStartChat?: (userId: number) => void;
  isUserOnline?: (userId: number) => boolean;
}

type Tab = "friends" | "received" | "sent";

interface FriendTabsProps {
  activeTab: Tab;
  friendsCount: number;
  receivedCount: number;
  onSelect: (tab: Tab) => void;
}

const FriendTabs = ({ activeTab, friendsCount, receivedCount, onSelect }: FriendTabsProps) => {
  const tabs: Array<{ id: Tab; label: string; badge?: number; alert?: boolean }> = [
    { id: "friends", label: "Friends", badge: friendsCount },
    { id: "received", label: "Received", badge: receivedCount > 0 ? receivedCount : undefined, alert: true },
    { id: "sent", label: "Sent" },
  ];

  return (
    <div className="flex border-b border-gray-100 px-2 pt-2">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onSelect(tab.id)}
          className={`flex-1 pb-2 text-xs font-semibold uppercase relative ${activeTab === tab.id ? "text-green-600" : "text-gray-500 hover:text-gray-700"}`}
        >
          {tab.label}
          {tab.badge !== undefined && (
            <>
              {" "}
              <span className={`ml-1 text-[10px] px-1.5 py-0.5 rounded-full ${tab.alert ? "bg-red-100 text-red-600" : "bg-gray-100"}`}>
                {tab.badge}
              </span>
            </>
          )}
          {activeTab === tab.id && <div className="absolute bottom-0 left-0 w-full h-0.5 bg-green-500" />}
        </button>
      ))}
    </div>
  );
};

interface AcceptedFriendsTabProps {
  friends: User[];
  onStartChat?: (userId: number) => void;
  isUserOnline?: (userId: number) => boolean;
}

const AcceptedFriendsTab = ({ friends, onStartChat, isUserOnline }: AcceptedFriendsTabProps) => {
  if (friends.length === 0) {
    return (
      <div className="text-center py-8">
        <p className="text-sm text-gray-500 mb-2">No friends yet.</p>
        <p className="text-xs text-gray-400">Search for users to add them!</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      {friends.map((friend) => (
        <div
          key={friend.id}
          onClick={() => onStartChat?.(Number(friend.id))}
          className="flex items-center justify-between p-3 hover:bg-gray-50 rounded-lg group transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative">
              <Avatar src={friend.avatarUrl || null} name={friend.username || "?"} size="md" />
              {isUserOnline?.(Number(friend.id)) && (
                <div className="absolute bottom-0 right-0 w-3 h-3 bg-gray-300 border-2 border-white rounded-full" />
              )}
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-medium text-gray-900 truncate">{friend.username}</h4>
              <p className="text-xs text-gray-500 truncate">Click to chat</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};

interface FriendRequestsTabProps {
  requests: FriendRequest[];
  type: "received" | "sent";
  emptyText: string;
  onAccept?: (id: number) => void;
  onReject?: (id: number) => void;
  onCancel?: (id: number) => void;
}

const FriendRequestsTab = ({ requests, type, emptyText, onAccept, onReject, onCancel }: FriendRequestsTabProps) => (
  <div className="flex flex-col gap-1">
    {requests.length === 0 ? (
      <div className="text-center py-8 text-sm text-gray-500">{emptyText}</div>
    ) : (
      requests.map((req) => (
        <FriendRequestItem
          key={req.id}
          user={type === "received" ? req.requester! : req.recipient!}
          type={type}
          onAccept={onAccept ? () => onAccept(req.id) : undefined}
          onReject={onReject ? () => onReject(req.id) : undefined}
          onCancel={onCancel ? () => onCancel(req.id) : undefined}
        />
      ))
    )}
  </div>
);

export const FriendList = ({ onStartChat, isUserOnline }: FriendListProps) => {
  const { friends, receivedRequests, sentRequests, acceptRequest, rejectRequest, cancelRequest, isLoading } = useFriends();
  const [activeTab, setActiveTab] = useState<Tab>("friends");

  if (isLoading) {
    return (
      <div className="flex justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white">
      <FriendTabs activeTab={activeTab} friendsCount={friends.length} receivedCount={receivedRequests.length} onSelect={setActiveTab} />
      <div className="flex-1 overflow-y-auto p-2">
        {activeTab === "friends" && <AcceptedFriendsTab friends={friends} onStartChat={onStartChat} isUserOnline={isUserOnline} />}
        {activeTab === "received" && (
          <FriendRequestsTab requests={receivedRequests} type="received" emptyText="No friend requests received." onAccept={acceptRequest} onReject={rejectRequest} />
        )}
        {activeTab === "sent" && (
          <FriendRequestsTab requests={sentRequests} type="sent" emptyText="No pending sent requests." onCancel={cancelRequest} />
        )}
      </div>
    </div>
  );
};
