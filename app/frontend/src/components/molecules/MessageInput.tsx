import React, { useState, FormEvent, useRef, useEffect } from "react";
import { Input } from "../atoms/Input";
import { Button } from "../atoms/Button";
import { createTypingNotifier } from "../../features/chat/lib/typingNotifier";

interface MessageInputProps {
  onSendMessage: (message: string) => void;
  onTyping?: (isTyping: boolean) => void;
  placeholder?: string;
  disabled?: boolean;
}

export const MessageInput = ({
  onSendMessage,
  onTyping,
  placeholder = "Type your message...",
  disabled = false,
}: MessageInputProps) => {
  const [message, setMessage] = useState("");
  const onTypingRef = useRef(onTyping);
  onTypingRef.current = onTyping;
  const [typing] = useState(() => createTypingNotifier((isTyping) => onTypingRef.current?.(isTyping)));

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setMessage(e.target.value);
    typing.keystroke();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    if (!message.trim() || disabled) return;

    onSendMessage(message.trim());
    setMessage("");
    typing.stop();
  };

  useEffect(() => () => typing.stop(), [typing]);

  return (
    <form
      onSubmit={handleSubmit}
      className="flex items-start gap-2 p-4 bg-white border-t border-gray-200"
    >
      <Input
        value={message}
        onChange={handleChange}
        placeholder={placeholder}
        disabled={disabled}
        containerClassName="flex-1"
        className="rounded-full"
      />

      <Button
        type="submit"
        variant="send"
        disabled={!message.trim() || disabled}
        className="shrink-0 rounded-full px-6"
      >
        Send
      </Button>
    </form>
  );
};
