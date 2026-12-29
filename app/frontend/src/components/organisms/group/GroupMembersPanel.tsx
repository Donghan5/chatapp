import { useState } from "react";
import { Avatar } from "../../atoms/Avatar";
import { Input } from "../../atoms/Input";
import { ChatRoom } from "../../../features/chat/types";
import { User } from "@chatapp/common-types";
import { chatApi } from "../../../features/chat/api/chatApi";
import { userApi } from "../../../features/users/api/userApi";
import styles from "./GroupMembersPanel.module.css";

interface GroupMembersPanelProps {
  room: ChatRoom;
  currentUser: User;
  onUpdate: () => void;
  isAdmin: boolean;
}

interface ParticipantRowProps {
  user: User;
  isCurrentUser: boolean;
  isCreator: boolean;
  canRemove: boolean;
  onRemove: (userId: number) => void;
}

const ParticipantRow = ({ user, isCurrentUser, isCreator, canRemove, onRemove }: ParticipantRowProps) => (
  <div className={styles.row}>
    <div className={styles.identity}>
      <Avatar src={user.avatarUrl} name={user.username} size="sm" />
      <div>
        <p className={styles.name}>
          {user.username} {isCurrentUser && "(You)"}
        </p>
        {isCreator && <span className={styles.adminBadge}>Admin</span>}
      </div>
    </div>
    {canRemove && (
      <button type="button" onClick={() => onRemove(Number(user.id))} className={styles.removeBtn}>
        Remove
      </button>
    )}
  </div>
);

export const GroupMembersPanel = ({ room, currentUser, onUpdate, isAdmin }: GroupMembersPanelProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<User[]>([]);

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }
    try {
      const users = await userApi.searchByUsername(query);
      const existingIds = new Set(room.participants?.map((p) => p.user.id));
      setSearchResults(users.filter((u) => !existingIds.has(u.id)));
    } catch (error) {
      console.error(error);
    }
  };

  const handleAddMember = async (userId: number) => {
    try {
      await chatApi.inviteUser(room.id, userId);
      onUpdate();
      setSearchQuery("");
      setSearchResults([]);
    } catch {
      alert("Failed to add member");
    }
  };

  const handleRemoveMember = async (userId: number) => {
    if (!confirm("Are you sure you want to remove this user?")) return;
    try {
      await chatApi.removeParticipant(room.id, userId);
      onUpdate();
    } catch {
      alert("Failed to remove member");
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.searchWrap}>
        <Input placeholder="Add new member..." value={searchQuery} onChange={(e) => handleSearch(e.target.value)} />
        {searchResults.length > 0 && (
          <div className={styles.dropdown}>
            {searchResults.map((user) => (
              <div key={user.id} onClick={() => handleAddMember(Number(user.id))} className={styles.dropdownRow}>
                <Avatar src={user.avatarUrl} name={user.username} size="sm" />
                <span>{user.username}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <h3 className={styles.heading}>{room.participants?.length || 0} Participants</h3>
      <div className={styles.list}>
        {room.participants?.map((p) => (
          <ParticipantRow
            key={p.user.id}
            user={p.user}
            isCurrentUser={p.user.id === currentUser.id}
            isCreator={room.createdBy?.id === p.user.id}
            canRemove={isAdmin && p.user.id !== currentUser.id}
            onRemove={handleRemoveMember}
          />
        ))}
      </div>
    </div>
  );
};
