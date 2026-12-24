import { useState } from "react";

const EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "👏"];

interface MessageActionsProps {
  onReact: (emoji: string) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

// Hidden until the message is hovered or focused; always visible on touch screens.
export const MessageActions = ({ onReact, onEdit, onDelete }: MessageActionsProps) => {
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const actionStyle = "rounded px-1 hover:text-gray-800 hover:underline";

  return (
    <div
      className={`mt-1 flex flex-wrap items-center gap-1 text-xs text-gray-500 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
        isPickerOpen ? "opacity-100" : "opacity-0"
      }`}
    >
      <button
        type="button"
        aria-expanded={isPickerOpen}
        onClick={() => setIsPickerOpen((open) => !open)}
        className={actionStyle}
      >
        React
      </button>
      {onEdit && <button type="button" onClick={onEdit} className={actionStyle}>Edit</button>}
      {onDelete && <button type="button" onClick={onDelete} className={actionStyle}>Delete</button>}
      {isPickerOpen && (
        <span className="flex gap-0.5 rounded-lg border border-gray-200 bg-white p-0.5">
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`React with ${emoji}`}
              onClick={() => {
                onReact(emoji);
                setIsPickerOpen(false);
              }}
              className="rounded p-1 text-base leading-none hover:bg-gray-100"
            >
              {emoji}
            </button>
          ))}
        </span>
      )}
    </div>
  );
};
