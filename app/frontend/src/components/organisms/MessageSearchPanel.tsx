import { FormEvent, useState } from "react";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import { MIN_SEARCH_LENGTH, useMessageSearch } from "../../features/chat/hooks/useMessageSearch";
import styles from "./MessageSearchPanel.module.css";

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
    <section aria-label="Search messages" className={styles.panel}>
      <form onSubmit={handleSubmit} className={styles.form}>
        <Input
          autoFocus
          aria-label="Search messages in this chat"
          placeholder="Search messages"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          containerClassName={styles.field}
          className={styles.input}
          variant="filled"
        />
        <Button type="submit" size="sm" disabled={isSearching || query.trim().length < MIN_SEARCH_LENGTH}>
          {isSearching ? "Searching" : "Search"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </form>

      {error && <p role="alert" className={styles.error}>{error}</p>}
      {!error && results?.length === 0 && <p className={styles.empty}>No messages found.</p>}
      {!error && results && results.length > 0 && (
        <ul className={styles.results}>
          {results.map((message) => (
            <li key={message.id} className={styles.item}>
              <span className={styles.content}>{message.content}</span>
              <time className={styles.time}>
                {new Date(message.createdAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
