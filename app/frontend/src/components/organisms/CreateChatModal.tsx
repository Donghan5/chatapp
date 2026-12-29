import { useState } from "react";
import { User } from "@chatapp/common-types";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import { Avatar } from "../atoms/Avatar";
import { userApi } from "../../features/users/api/userApi";
import styles from "./CreateChatModal.module.css";

interface CreateChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (roomName: string, inviteUserIds: number[]) => void;
}

const getDisplayName = (user: User): string => user.username || user.name || "";

const useUserSearch = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const search = async () => {
    if (!searchQuery.trim()) return;
    setIsLoading(true);
    setError("");
    setSearchResults([]);
    setSelectedUser(null);
    try {
      const users = await userApi.searchByUsername(searchQuery);
      setSearchResults(users);
      if (users.length === 0) setError("No users found.");
    } catch (err) {
      console.error(err);
      setError("Error occurred while searching.");
    } finally {
      setIsLoading(false);
    }
  };

  const reset = () => {
    setSearchQuery("");
    setSearchResults([]);
    setSelectedUser(null);
    setError("");
  };

  return { searchQuery, setSearchQuery, searchResults, selectedUser, setSelectedUser, isLoading, error, setError, search, reset };
};

interface UserResultRowProps {
  user: User;
  isSelected: boolean;
  onSelect: (user: User) => void;
}

const UserResultRow = ({ user, isSelected, onSelect }: UserResultRowProps) => {
  const displayName = getDisplayName(user);
  return (
    <div
      onClick={() => onSelect(user)}
      className={`${styles.row} ${isSelected ? styles.rowSelected : ""}`.trim()}
    >
      <Avatar src={user.avatarUrl} name={displayName} size="md" />
      <div className={styles.userMeta}>
        <p className={styles.userName}>{displayName}</p>
        <p className={styles.userEmail}>{user.email}</p>
      </div>
      {isSelected && (
        <div className={styles.checkBadge}>
          <svg width="12" height="12" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
          </svg>
        </div>
      )}
    </div>
  );
};

export const CreateChatModal = ({ isOpen, onClose, onCreate }: CreateChatModalProps) => {
  const state = useUserSearch();

  if (!isOpen) return null;

  const handleClose = () => {
    state.reset();
    onClose();
  };

  const handleCreate = () => {
    if (!state.selectedUser) return;
    const userIdNumber = Number(state.selectedUser.id);
    if (isNaN(userIdNumber)) {
      state.setError("Invalid User ID format.");
      return;
    }
    onCreate(getDisplayName(state.selectedUser) || "Unknown", [userIdNumber]);
    handleClose();
  };

  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>New Chat</h2>
          <button type="button" onClick={handleClose} aria-label="Close" className={styles.closeBtn}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className={styles.searchRow}>
          <Input
            value={state.searchQuery}
            onChange={(e) => state.setSearchQuery(e.target.value)}
            placeholder="Search by username"
            containerClassName={styles.searchField}
            onKeyDown={(e) => e.key === "Enter" && state.search()}
          />
          <Button onClick={state.search} disabled={state.isLoading}>
            {state.isLoading ? "..." : "Search"}
          </Button>
        </div>
        {state.error && <p role="alert" className={styles.error}>{state.error}</p>}
        <div className={styles.list}>
          {state.searchResults.map((user) => (
            <UserResultRow
              key={user.id}
              user={user}
              isSelected={state.selectedUser?.id === user.id}
              onSelect={state.setSelectedUser}
            />
          ))}
          {!state.isLoading && state.searchResults.length === 0 && !state.error && (
            <div className={styles.empty}>Search for a user to start chatting</div>
          )}
        </div>
        <div className={styles.footer}>
          <Button variant="ghost" onClick={handleClose}>Cancel</Button>
          <Button variant="primary" onClick={handleCreate} disabled={!state.selectedUser}>Start Chat</Button>
        </div>
      </div>
    </div>
  );
};
