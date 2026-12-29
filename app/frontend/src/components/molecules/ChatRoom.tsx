import { Avatar } from "../atoms/Avatar";
import styles from "./ChatRoom.module.css";

interface ChatRoomProps {
  id: string;
  name: string;
  avatarUrl?: string;
  lastMessage?: string;
  unreadCount?: number;
  isActive?: boolean;
  onClick: (id: string) => void;
}

export const ChatRoom = ({
  id,
  name,
  avatarUrl,
  lastMessage,
  unreadCount = 0,
  isActive = false,
  onClick,
}: ChatRoomProps) => (
  <div
    onClick={() => onClick(id)}
    className={`${styles.row} ${isActive ? styles.active : ""}`.trim()}
  >
    <div className={styles.body}>
      <Avatar src={avatarUrl} name={name} size="md" />
      <div className={styles.text}>
        <span className={styles.name}>{name}</span>
        <p className={styles.preview}>{lastMessage || "No messages yet."}</p>
      </div>
      {unreadCount > 0 && (
        <span className={styles.badge}>{unreadCount > 99 ? "99+" : unreadCount}</span>
      )}
    </div>
  </div>
);
