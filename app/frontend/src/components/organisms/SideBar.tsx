import { useState, useRef } from "react";
import { Avatar } from "../atoms/Avatar";
import { Input } from "../atoms/Input";
import { ProfileModal } from "../organisms/ProfileModal";
import { CreateChatModal } from "../organisms/CreateChatModal";
import { useOutsideClick } from "../../hooks/useOutsideClick";
import { FriendList } from "../../features/friends/ui/FriendList";
import { User } from "@chatapp/common-types";
import { ChatRoom } from "../../features/chat/types";
import { chatApi } from "../../features/chat/api/chatApi";
import { usePresence } from "../../features/chat/hooks/usePresence";
import styles from "./SideBar.module.css";

interface SideBarProps {
  user: User;
  rooms: ChatRoom[];
  activeRoomId: string | null;
  onLogout?: () => void;
  onSelectRoom: (roomId: string) => void;
  onCreateRoom?: (roomName: string, inviteUserIds: number[]) => void;
  loading?: boolean;
}

interface SideBarHeaderProps {
  user: User;
  onOpenProfile: () => void;
  onOpenCreate: () => void;
  onLogout?: () => void;
}

const SideBarHeader = ({ user, onOpenProfile, onOpenCreate, onLogout }: SideBarHeaderProps) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useOutsideClick(menuRef, () => {
    if (isMenuOpen) setIsMenuOpen(false);
  });

  return (
    <header className={styles.header}>
      <div className={styles.menuAnchor} ref={menuRef}>
        <button
          type="button"
          className={styles.avatarBtn}
          aria-label="Account menu"
          onClick={() => setIsMenuOpen((prev) => !prev)}
        >
          <Avatar src={user.avatarUrl || null} name={user.name || user.email?.split("@")[0] || "?"} size="md" />
        </button>
        {isMenuOpen && (
          <div className={styles.menu}>
            <div className={styles.menuHeader}>
              <h3 className={styles.menuName}>{user.name}</h3>
              <p className={styles.menuEmail}>{user.email}</p>
            </div>
            <div className={styles.menuActions}>
              <button
                type="button"
                onClick={() => { setIsMenuOpen(false); onOpenProfile(); }}
                className={styles.menuItem}
              >
                Profile Settings
              </button>
              <button
                type="button"
                onClick={() => { setIsMenuOpen(false); onLogout?.(); }}
                className={`${styles.menuItem} ${styles.menuItemDanger}`}
              >
                Logout
              </button>
            </div>
          </div>
        )}
      </div>
      <button type="button" onClick={onOpenCreate} aria-label="New chat" className={styles.iconBtn}>
        <svg width="22" height="22" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
        </svg>
      </button>
    </header>
  );
};

interface ChatRoomListProps {
  rooms: ChatRoom[];
  activeRoomId: string | null;
  loading: boolean;
  onSelectRoom: (roomId: string) => void;
}

const ChatRoomList = ({ rooms, activeRoomId, loading, onSelectRoom }: ChatRoomListProps) => {
  if (rooms.length === 0) {
    return loading ? null : <div className={styles.empty}>No active conversations.</div>;
  }
  return (
    <>
      {rooms.map((room) => (
        <div
          key={room.id}
          onClick={() => onSelectRoom(room.id)}
          className={`${styles.roomRow} ${activeRoomId === room.id ? styles.roomRowActive : ""}`.trim()}
        >
          <Avatar src={room.avatarUrl} name={room.name} size="md" />
          <div className={styles.roomBody}>
            <div className={styles.roomTop}>
              <h3 className={styles.roomName}>{room.name}</h3>
              <span className={styles.roomDate}>{room.updatedAt ? new Date(room.updatedAt).toLocaleDateString() : ""}</span>
            </div>
            <p className={styles.roomPreview}>{room.lastMessage || "No messages."}</p>
          </div>
        </div>
      ))}
    </>
  );
};

const SIDEBAR_TABS: Array<{ id: "chats" | "friends"; label: string }> = [
  { id: "chats", label: "Chats" },
  { id: "friends", label: "Friends" },
];

const SideBarTabs = ({
  viewMode,
  onChange,
}: {
  viewMode: "chats" | "friends";
  onChange: (mode: "chats" | "friends") => void;
}) => (
  <div className={styles.tabs}>
    {SIDEBAR_TABS.map((tab) => (
      <button
        key={tab.id}
        type="button"
        onClick={() => onChange(tab.id)}
        className={`${styles.tab} ${viewMode === tab.id ? styles.tabActive : ""}`.trim()}
      >
        {tab.label}
      </button>
    ))}
  </div>
);

export const SideBar = ({
  user, rooms, activeRoomId, onLogout, onSelectRoom, onCreateRoom, loading = false,
}: SideBarProps) => {
  const [viewMode, setViewMode] = useState<"chats" | "friends">("chats");
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const { isUserOnline } = usePresence();

  const filteredRooms = rooms.filter((room) =>
    room.name?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false,
  );

  const handleStartDirectChat = async (friendId: number) => {
    try {
      const room = await chatApi.createOrGetDM(friendId);
      setViewMode("chats");
      onSelectRoom(room.id);
    } catch (error) {
      console.error("Failed to create or get DM room:", error);
    }
  };

  return (
    <aside className={`${styles.sidebar} ${activeRoomId ? styles.hiddenOnMobile : ""}`.trim()}>
      <SideBarHeader
        user={user}
        onOpenProfile={() => setIsProfileOpen(true)}
        onOpenCreate={() => setIsCreateModalOpen(true)}
        onLogout={onLogout}
      />
      <SideBarTabs viewMode={viewMode} onChange={setViewMode} />
      <div className={styles.searchWrap}>
        <Input
          variant="filled"
          placeholder={viewMode === "chats" ? "Search Chat" : "Search Friend"}
          className={styles.searchInput}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>
      <div className={styles.scrollArea}>
        {viewMode === "chats" ? (
          <ChatRoomList
            rooms={filteredRooms}
            activeRoomId={activeRoomId}
            loading={loading}
            onSelectRoom={onSelectRoom}
          />
        ) : (
          <FriendList onStartChat={handleStartDirectChat} isUserOnline={isUserOnline} />
        )}
      </div>
      <ProfileModal
        user={user}
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        onUpdate={() => setIsProfileOpen(false)}
      />
      <CreateChatModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={onCreateRoom ?? (() => {})}
      />
    </aside>
  );
};
