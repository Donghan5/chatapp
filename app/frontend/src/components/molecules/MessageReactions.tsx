import { summarizeReactions } from "../../features/chat/lib/messages";
import type { Reaction } from "../../features/chat/types";
import styles from "./MessageReactions.module.css";

interface MessageReactionsProps {
  reactions: Reaction[];
  currentUserId: number;
  onToggle: (emoji: string) => void;
}

export const MessageReactions = ({ reactions, currentUserId, onToggle }: MessageReactionsProps) => {
  if (reactions.length === 0) return null;

  return (
    <div className={styles.list}>
      {summarizeReactions(reactions, currentUserId).map(({ emoji, count, isMine }) => (
        <button
          key={emoji}
          type="button"
          aria-pressed={isMine}
          aria-label={`${emoji} ${count}`}
          onClick={() => onToggle(emoji)}
          className={`${styles.pill} ${isMine ? styles.mine : ""}`.trim()}
        >
          {emoji} {count}
        </button>
      ))}
    </div>
  );
};
