import { useState } from "react";
import { User } from "@chatapp/common-types";
import { useFriends } from "../hooks/useFriends";
import type { FriendRequest } from "../api/friendsApi";
import { Avatar } from "../../../components/atoms/Avatar";
import { FriendRequestItem } from "./FriendRequestItem";
import styles from "./FriendList.module.css";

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
    <div className={styles.tabs}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onSelect(tab.id)}
          className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ""}`.trim()}
        >
          {tab.label}
          {tab.badge !== undefined && (
            <>
              {" "}
              <span className={`${styles.badge} ${tab.alert ? styles.badgeAlert : ""}`.trim()}>
                {tab.badge}
              </span>
            </>
          )}
          {activeTab === tab.id && <div className={styles.tabIndicator} />}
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
      <div className={styles.empty}>
        <p>No friends yet.</p>
        <p className={styles.emptyHint}>Search for users to add them!</p>
      </div>
    );
  }
  return (
    <div className={styles.stack}>
      {friends.map((friend) => (
        <div key={friend.id} onClick={() => onStartChat?.(Number(friend.id))} className={styles.friendRow}>
          <div className={styles.avatarWrap}>
            <Avatar src={friend.avatarUrl || null} name={friend.username || "?"} size="md" />
            {isUserOnline?.(Number(friend.id)) && <div className={styles.onlineDot} />}
          </div>
          <div className={styles.friendMeta}>
            <h4 className={styles.friendName}>{friend.username}</h4>
            <p className={styles.friendSub}>Click to chat</p>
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
  <div className={styles.stack}>
    {requests.length === 0 ? (
      <div className={styles.empty}>{emptyText}</div>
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
      <div className={styles.loaderWrap}>
        <div className={styles.spinner} />
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <FriendTabs activeTab={activeTab} friendsCount={friends.length} receivedCount={receivedRequests.length} onSelect={setActiveTab} />
      <div className={styles.list}>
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
