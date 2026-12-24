import { FormEvent, useState } from "react";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import { MIN_SEARCH_LENGTH, useMessageSearch } from "../../features/chat/hooks/useMessageSearch";

interface MessageSearchPanelProps {
  roomId: string;
  onClose: () => void;
}

export const MessageSearchPanel = ({ roomId, onClose }: MessageSearchPanelProps) => {
  const [query, setQuery] = useState("");
  const { results, isSearching, error, search } = useMessageSearch(roomId);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void search(query);
  };

  return (
    <section aria-label="Search messages" className="border-b border-gray-200 bg-white p-3">
      <form onSubmit={handleSubmit} className="flex items-start gap-2">
        <Input
          autoFocus
          aria-label="Search messages in this chat"
          placeholder="Search messages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          containerClassName="flex-1"
          className="text-sm"
        />
        <Button type="submit" size="sm" disabled={isSearching || query.trim().length < MIN_SEARCH_LENGTH}>
          {isSearching ? "Searching" : "Search"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </form>

      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {!error && results?.length === 0 && (
        <p className="mt-2 text-sm text-gray-500">No messages found.</p>
      )}
      {!error && results && results.length > 0 && (
        <ul className="mt-2 max-h-48 overflow-y-auto">
          {results.map((message) => (
            <li key={message.id} className="flex items-baseline justify-between gap-3 py-1 text-sm">
              <span className="min-w-0 break-words text-gray-900">{message.content}</span>
              <time className="shrink-0 text-xs text-gray-500">
                {new Date(message.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
