import { summarizeReactions } from "../../features/chat/lib/messages";
import type { Reaction } from "../../features/chat/types";

interface MessageReactionsProps {
  reactions: Reaction[];
  currentUserId: number;
  onToggle: (emoji: string) => void;
}

export const MessageReactions = ({ reactions, currentUserId, onToggle }: MessageReactionsProps) => {
  if (reactions.length === 0) return null;

  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {summarizeReactions(reactions, currentUserId).map(({ emoji, count, isMine }) => (
        <button
          key={emoji}
          type="button"
          aria-pressed={isMine}
          aria-label={`${emoji} ${count}`}
          onClick={() => onToggle(emoji)}
          className={`rounded-full border px-2 py-0.5 text-xs ${
            isMine ? "border-blue-400 bg-blue-50 text-blue-700" : "border-gray-200 bg-white text-gray-700"
          }`}
        >
          {emoji} {count}
        </button>
      ))}
    </div>
  );
};
