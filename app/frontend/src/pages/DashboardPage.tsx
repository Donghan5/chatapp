import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { User } from "@chatapp/common-types";
import { useAuth } from "../features/auth/hooks/useAuth";
import { useChat, type FailedSend } from "../features/chat/hooks/useChat";
import type { ChatRoom, Message } from "../features/chat/types";
import { SideBar } from "../components/organisms/SideBar";
import { Header } from "../components/organisms/Header";
import { GroupSettingsModal } from "../components/organisms/GroupSettingsModal";
import { MessageSearchPanel } from "../components/organisms/MessageSearchPanel";
import { ChatBubble } from "../components/molecules/ChatBubble";
import { MessageInput } from "../components/molecules/MessageInput";
import { useNotifications } from "../features/chat/hooks/useNotifications";
import styles from "./DashboardPage.module.css";

interface MessageTimelineProps {
  messages: Message[];
  isLoading: boolean;
  user: User;
  room: ChatRoom;
  onToggleReaction: (messageId: string, emoji: string, userId: number) => Promise<boolean>;
  onEditMessage: (messageId: string, content: string) => Promise<boolean>;
  onDeleteMessage: (messageId: string) => void;
}

const MessageTimeline = ({
  messages, isLoading, user, room, onToggleReaction, onEditMessage, onDeleteMessage,
}: MessageTimelineProps) => (
  <div className={styles.timeline}>
    {isLoading && messages.length === 0 ? (
      <div className={styles.centerNote}>
        <span className={styles.loadingText}>Loading messages...</span>
      </div>
    ) : (
      Array.isArray(messages) && messages.map((msg) => {
        const isMe = String(msg.senderId) === String(user.id);
        const timestamp = msg.createdAt
          ? new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
          : "";
        return (
          <ChatBubble
            key={msg.id || msg.createdAt}
            message={msg.content}
            timestamp={timestamp}
            isMe={isMe}
            senderName={!isMe ? room.name : undefined}
            avatarUrl={!isMe ? room.avatarUrl : undefined}
            status={isMe || msg.status === "deleted" ? msg.status : undefined}
            currentUserId={Number(user.id)}
            reactions={msg.reactions}
            onToggleReaction={(emoji) => void onToggleReaction(msg.id, emoji, Number(user.id))}
            onEdit={isMe && !msg.fileUrl ? (content) => onEditMessage(msg.id, content) : undefined}
            onDelete={isMe ? () => onDeleteMessage(msg.id) : undefined}
          />
        );
      })
    )}
    {!isLoading && messages.length === 0 && (
      <div className={styles.centerNote}>
        <span className={styles.emptyPill}>No messages yet.</span>
      </div>
    )}
  </div>
);

const TypingIndicator = ({ typingUsers }: { typingUsers: Map<number, string> }) => {
  if (typingUsers.size === 0) return null;
  return (
    <div className={styles.typingBar}>
      <div className={styles.typingDots}>
        {["0ms", "150ms", "300ms"].map((delay) => (
          <span key={delay} className={styles.dot} style={{ animationDelay: delay }} />
        ))}
      </div>
      <span className={styles.typingLabel}>{Array.from(typingUsers.values()).join(", ")} typing...</span>
    </div>
  );
};

interface FailedSendListProps {
  failedSends: FailedSend[];
  onRetry: (clientMessageId: string) => void;
  onDismiss: (clientMessageId: string) => void;
}

const FailedSendList = ({ failedSends, onRetry, onDismiss }: FailedSendListProps) => {
  if (failedSends.length === 0) return null;
  return (
    <ul role="alert" className={styles.failedList}>
      {failedSends.map((failed) => (
        <li key={failed.clientMessageId} className={styles.failedRow}>
          <div className={styles.failedMeta}>
            <p className={styles.failedContent}>{failed.content}</p>
            <p className={styles.failedError}>{failed.error}</p>
          </div>
          {failed.retryable && (
            <button type="button" onClick={() => onRetry(failed.clientMessageId)} className={styles.retryBtn}>
              Send again
            </button>
          )}
          <button type="button" onClick={() => onDismiss(failed.clientMessageId)} className={styles.discardBtn}>
            Discard
          </button>
        </li>
      ))}
    </ul>
  );
};

const EmptyChatPlaceholder = () => (
  <div className={styles.placeholder}>
    <div className={styles.placeholderInner}>
      <div className={styles.placeholderEmblem}>
        <svg width="30" height="30" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      </div>
      <h2 className={styles.placeholderTitle}>ChatApp Web</h2>
      <p className={styles.placeholderBody}>
        Select a conversation or start a new chat to begin messaging.
      </p>
    </div>
  </div>
);

interface ActiveRoomPaneProps {
  room: ChatRoom;
  user: User;
  chat: ReturnType<typeof useChat>;
  isSearchOpen: boolean;
  isSettingsOpen: boolean;
  onToggleSearch: () => void;
  onCloseSearch: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onLeftRoom: () => void;
  onDeleteMessage: (messageId: string) => void;
}

const ActiveRoomPane = ({
  room, user, chat, isSearchOpen, isSettingsOpen,
  onToggleSearch, onCloseSearch, onOpenSettings, onCloseSettings, onLeftRoom, onDeleteMessage,
}: ActiveRoomPaneProps) => (
  <>
    {/* Keys reset per-room state; siblings need different ones. */}
    <Header
      room={room}
      onToggleSearch={onToggleSearch}
      onOpenSettings={room.isGroupChat ? onOpenSettings : undefined}
      onBack={onLeftRoom}
    />
    {isSearchOpen && (
      <MessageSearchPanel key={`search-${room.id}`} roomId={room.id} onClose={onCloseSearch} />
    )}
    {isSettingsOpen && (
      <GroupSettingsModal
        key={`settings-${room.id}`}
        room={room}
        currentUser={user}
        onClose={onCloseSettings}
        onRoomChanged={chat.refreshRooms}
        onLeft={onLeftRoom}
      />
    )}
    <MessageTimeline
      messages={chat.messages}
      isLoading={chat.isLoading}
      user={user}
      room={room}
      onToggleReaction={chat.toggleReaction}
      onEditMessage={chat.editMessage}
      onDeleteMessage={onDeleteMessage}
    />
    <TypingIndicator typingUsers={chat.typingUsers} />
    {chat.actionError && <p role="alert" className={styles.actionError}>{chat.actionError}</p>}
    <FailedSendList failedSends={chat.failedSends} onRetry={chat.retryFailedSend} onDismiss={chat.dismissFailedSend} />
    <MessageInput key={`input-${room.id}`} onSendMessage={chat.sendMessage} onTyping={chat.sendTyping} placeholder="Type a message" />
  </>
);

const DashboardPage = () => {
  const navigate = useNavigate();
  const { user, logout, isLoading: isAuthLoading } = useAuth();
  const chat = useChat();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useNotifications(chat.activeRoomId);

  useEffect(() => {
    if (!isAuthLoading && !user) navigate("/login");
  }, [user, isAuthLoading, navigate]);

  if (isAuthLoading) {
    return (
      <div className={styles.authLoader}>
        <div className={styles.spinner} />
      </div>
    );
  }
  if (!user) return null;

  const selectedRoom = chat.rooms.find((room) => room.id === chat.activeRoomId) || null;
  const handleSelectRoom = (roomId: string) => {
    setIsSearchOpen(false);
    setIsSettingsOpen(false);
    chat.selectRoom(roomId);
  };
  const handleDeleteMessage = (messageId: string) => {
    if (confirm("Delete this message for everyone?")) void chat.deleteMessage(messageId);
  };
  const handleLeftRoom = () => {
    setIsSettingsOpen(false);
    chat.closeRoom();
  };

  return (
    <div className={styles.shell}>
      <SideBar
        user={user}
        rooms={chat.rooms}
        activeRoomId={chat.activeRoomId}
        onSelectRoom={handleSelectRoom}
        onLogout={logout}
        onCreateRoom={chat.createRoom}
        loading={chat.isLoading}
      />
      <main className={`${styles.main} ${!selectedRoom ? styles.mainHiddenOnMobile : ""}`.trim()}>
        {selectedRoom ? (
          <ActiveRoomPane
            room={selectedRoom}
            user={user}
            chat={chat}
            isSearchOpen={isSearchOpen}
            isSettingsOpen={isSettingsOpen}
            onToggleSearch={() => setIsSearchOpen((open) => !open)}
            onCloseSearch={() => setIsSearchOpen(false)}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onCloseSettings={() => setIsSettingsOpen(false)}
            onLeftRoom={handleLeftRoom}
            onDeleteMessage={handleDeleteMessage}
          />
        ) : (
          <EmptyChatPlaceholder />
        )}
      </main>
    </div>
  );
};

export default DashboardPage;
