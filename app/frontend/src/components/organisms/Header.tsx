import { ChatRoom } from "../../features/chat/types";
import { Button } from "../atoms/Button";
import { Avatar } from "../atoms/Avatar";
import styles from "./Header.module.css";

interface HeaderProps {
  room: ChatRoom;
  onToggleSearch: () => void;
  // Omitted for direct messages, which have no group settings.
  onOpenSettings?: () => void;
  onBack?: () => void;
}

export const Header = ({ room, onToggleSearch, onOpenSettings, onBack }: HeaderProps) => (
  <header className={styles.header}>
    <div className={styles.identity}>
      {onBack && (
        <Button variant="ghost" size="icon" aria-label="Back to chats" onClick={onBack} className={styles.backBtn}>
          <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M15 19l-7-7 7-7" />
          </svg>
        </Button>
      )}
      <Avatar src={room.avatarUrl || undefined} name={room.name} size="md" />
      <div className={styles.meta}>
        <h2 className={styles.name}>{room.name}</h2>
        <p className={styles.status}>online</p>
      </div>
    </div>

    <div className={styles.actions}>
      <Button
        variant="ghost"
        size="icon"
        title="Search messages"
        aria-label="Search messages"
        onClick={onToggleSearch}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" className={styles.icon}>
          <path d="M10 2a8 8 0 105.293 14.293l4.707 4.707 1.414-1.414-4.707-4.707A8 8 0 0010 2zm0 2a6 6 0 110 12A6 6 0 0110 4z" />
        </svg>
      </Button>

      {onOpenSettings && (
        <Button
          variant="ghost"
          size="icon"
          title="Group settings"
          aria-label="Group settings"
          onClick={onOpenSettings}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" className={styles.icon}>
            <path d="M12 7a2 2 0 110-4 2 2 0 010 4zm0 6a2 2 0 110-4 2 2 0 010 4zm0 6a2 2 0 110-4 2 2 0 010 4z" />
          </svg>
        </Button>
      )}
    </div>
  </header>
);
