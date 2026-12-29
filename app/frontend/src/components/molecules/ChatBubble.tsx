import { useState } from "react";
import { Avatar } from "../atoms/Avatar";
import { MessageStatusIcon } from "../atoms/MessageStatus";
import { MessageActions } from "./MessageActions";
import { MessageEditForm } from "./MessageEditForm";
import { MessageReactions } from "./MessageReactions";
import type { Reaction } from "../../features/chat/types";
import styles from "./ChatBubble.module.css";

interface ChatBubbleProps {
  message: string;
  timestamp: string;
  isMe: boolean;
  senderName?: string;
  avatarUrl?: string;
  status?: "sent" | "delivered" | "read" | "deleted";
  currentUserId: number;
  reactions?: Reaction[];
  onToggleReaction: (emoji: string) => void;
  // Given only for messages the user may change.
  onEdit?: (content: string) => Promise<boolean>;
  onDelete?: () => void;
}

interface BubbleContentProps {
  message: string;
  timestamp: string;
  isMe: boolean;
  isDeleted: boolean;
  status?: "sent" | "delivered" | "read" | "deleted";
}

const BubbleContent = ({ message, timestamp, isMe, isDeleted, status }: BubbleContentProps) => (
  <div
    className={`${styles.bubble} ${isMe ? styles.bubbleMe : styles.bubbleOther} ${
      isDeleted ? styles.deleted : ""
    }`.trim()}
  >
    <span>{isDeleted ? "This message was deleted" : message}</span>
    <span className={styles.meta}>
      <span>{timestamp}</span>
      {isMe && <MessageStatusIcon status={status} />}
    </span>
  </div>
);

export const ChatBubble = ({
  message,
  timestamp,
  isMe,
  senderName,
  avatarUrl,
  status,
  currentUserId,
  reactions = [],
  onToggleReaction,
  onEdit,
  onDelete,
}: ChatBubbleProps) => {
  const [isEditing, setIsEditing] = useState(false);
  const isDeleted = status === "deleted";

  return (
    <div className={`${styles.row} ${isMe ? styles.rowMe : styles.rowOther}`}>
      {!isMe && (
        <div className={styles.avatarWrap}>
          <Avatar src={avatarUrl} name={senderName} size="sm" />
        </div>
      )}
      <div className={`${styles.column} ${isMe ? styles.columnMe : styles.columnOther}`}>
        {!isMe && senderName && <span className={styles.senderName}>{senderName}</span>}
        {isEditing && onEdit && !isDeleted ? (
          <MessageEditForm initialContent={message} onSave={onEdit} onClose={() => setIsEditing(false)} />
        ) : (
          <BubbleContent message={message} timestamp={timestamp} isMe={isMe} isDeleted={isDeleted} status={status} />
        )}
        {!isDeleted && !isEditing && (
          <>
            <MessageReactions reactions={reactions} currentUserId={currentUserId} onToggle={onToggleReaction} />
            <div className={styles.actionsSlot}>
              <MessageActions
                onReact={onToggleReaction}
                onEdit={onEdit && (() => setIsEditing(true))}
                onDelete={onDelete}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};
