import { useState } from "react";
import styles from "./MessageActions.module.css";

const EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "👏"];

interface MessageActionsProps {
  onReact: (emoji: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export const MessageActions = ({ onReact, onEdit, onDelete }: MessageActionsProps) => {
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  return (
    <div className={styles.bar}>
      <button
        type="button"
        aria-expanded={isPickerOpen}
        onClick={() => setIsPickerOpen((open) => !open)}
        className={styles.action}
      >
        React
      </button>
      {onEdit && <button type="button" onClick={onEdit} className={styles.action}>Edit</button>}
      {onDelete && <button type="button" onClick={onDelete} className={styles.action}>Delete</button>}
      {isPickerOpen && (
        <span className={styles.picker}>
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`React with ${emoji}`}
              onClick={() => {
                onReact(emoji);
                setIsPickerOpen(false);
              }}
              className={styles.emoji}
            >
              {emoji}
            </button>
          ))}
        </span>
      )}
    </div>
  );
};
