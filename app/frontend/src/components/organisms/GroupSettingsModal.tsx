import { useState, useEffect } from "react";
import { User } from "@chatapp/common-types";
import { ChatRoom } from "../../features/chat/types";
import { chatApi } from "../../features/chat/api/chatApi";
import styles from "./GroupSettingsModal.module.css";

interface GroupSettingsModalProps {
  onClose: () => void;
  room: ChatRoom;
  currentUser: User;
  onRoomChanged: () => void;
  onLeft: () => void;
}

type GroupMember = User & { role?: string };
type RoleMap = { [userId: number]: "admin" | "user" };

const useGroupSettingsState = (room: ChatRoom, currentUser: User) => {
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [newName, setNewName] = useState(room.name);
  const [memberRoles, setMemberRoles] = useState<RoleMap>({});
  const [isAdmin, setIsAdmin] = useState(false);
  // Only the creator may rename a group; other settings require admin.
  const [isCreator, setIsCreator] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMembers = async () => {
    const fetchedRoom = await chatApi.getRoom(String(room.id));
    const participants = fetchedRoom.participants ?? [];
    const currentUserId = Number(currentUser.id);
    setMembers(participants.map((p) => ({ ...p.user, role: p.role })));
    setMemberRoles(Object.fromEntries(participants.map((p) => [p.userId, p.role])));
    setIsAdmin(participants.some((p) => Number(p.userId) === currentUserId && p.role === "admin"));
    setIsCreator(Number(fetchedRoom.createdBy?.id) === currentUserId);
  };

  const run = async (action: () => Promise<unknown>, failure: string): Promise<boolean> => {
    setError(null);
    try {
      await action();
      return true;
    } catch (cause) {
      console.error(failure, cause);
      setError(failure);
      return false;
    }
  };

  useEffect(() => {
    void run(loadMembers, "Could not load the group.");
  }, [room.id, currentUser.id]);

  return { members, newName, setNewName, memberRoles, isAdmin, isCreator, error, loadMembers, run };
};

interface InviteSectionProps {
  roomId: string;
  members: GroupMember[];
  run: (action: () => Promise<unknown>, failure: string) => Promise<boolean>;
  onInvited: () => Promise<void>;
}

const GroupInviteSection = ({ roomId, members, run, onInvited }: InviteSectionProps) => {
  const [inviteUsername, setInviteUsername] = useState("");
  const [searchResults, setSearchResults] = useState<User[]>([]);

  const handleSearch = async () => {
    if (inviteUsername.trim().length < 2) return;
    await run(async () => {
      const results = await chatApi.searchUsers(inviteUsername.trim());
      const memberIds = new Set(members.map((m) => Number(m.id)));
      setSearchResults(results.filter((u) => !memberIds.has(Number(u.id))));
    }, "Could not search users.");
  };

  const handleInvite = async (userId: number) => {
    await run(async () => {
      await chatApi.inviteUser(roomId, userId);
      setSearchResults([]);
      setInviteUsername("");
      await onInvited();
    }, "Could not add the member.");
  };

  return (
    <div className={styles.section}>
      <h3 className={styles.sectionLabel}>Invite Member</h3>
      <div className={styles.inlineRow}>
        <input
          type="text"
          value={inviteUsername}
          onChange={(e) => setInviteUsername(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSearch()}
          placeholder="Search email or username..."
          className={styles.textInput}
        />
        <button onClick={handleSearch} aria-label="Search users" className={styles.searchBtn}>
          <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-4.35-4.35M11 19a8 8 0 100-16 8 8 0 000 16z" />
          </svg>
        </button>
      </div>
      {searchResults.length > 0 && (
        <div className={styles.resultsBox}>
          {searchResults.map((user) => (
            <div key={user.id} className={styles.resultRow}>
              <span>{user.username}</span>
              <button onClick={() => handleInvite(Number(user.id))} className={styles.addBtn}>+ Add</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

interface MemberRowProps {
  member: GroupMember;
  role: "admin" | "user";
  canManage: boolean;
  onUpdateRole: (userId: number, role: "admin" | "user") => void;
  onRemove: (userId: number) => void;
}

const GroupMemberRow = ({ member, role, canManage, onUpdateRole, onRemove }: MemberRowProps) => (
  <div className={styles.memberRow}>
    <div className={styles.memberInfo}>
      <div className={styles.memberAvatar}>
        {member.avatarUrl ? (
          <img src={member.avatarUrl} alt="" className={styles.memberAvatarImg} />
        ) : (
          member.username?.[0] || "?"
        )}
      </div>
      <span className={styles.memberName}>{member.username}</span>
      {role === "admin" && <span className={styles.adminTag}>Admin</span>}
    </div>
    {canManage && (
      <div className={styles.memberActions}>
        <select
          aria-label="Member role"
          value={role}
          onChange={(e) => onUpdateRole(Number(member.id), e.target.value as "admin" | "user")}
          className={styles.roleSelect}
        >
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>
        <button onClick={() => onRemove(Number(member.id))} className={styles.removeBtn}>Remove</button>
      </div>
    )}
  </div>
);

interface RenameSectionProps {
  value: string;
  isCreator: boolean;
  onChange: (name: string) => void;
  onSave: () => void;
}

const GroupRenameSection = ({ value, isCreator, onChange, onSave }: RenameSectionProps) => (
  <div className={styles.section}>
    <label htmlFor="group-name-input" className={styles.sectionLabel}>Group Name</label>
    <div className={styles.inlineRow}>
      <input
        id="group-name-input"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={!isCreator}
        className={styles.textInput}
      />
      {isCreator && (
        <button onClick={onSave} className={styles.saveBtn}>Save</button>
      )}
    </div>
  </div>
);

export const GroupSettingsModal = ({
  onClose, room, currentUser, onRoomChanged, onLeft,
}: GroupSettingsModalProps) => {
  const state = useGroupSettingsState(room, currentUser);

  const handleSaveName = async () => {
    const name = state.newName.trim();
    if (!name || name === room.name) return;
    if (await state.run(() => chatApi.updateRoomName(room.id, name), "Could not rename the group.")) onRoomChanged();
  };

  const handleRemoveMember = async (userId: number) => {
    if (!confirm("Remove this member?")) return;
    await state.run(async () => {
      await chatApi.removeParticipant(room.id, userId);
      await state.loadMembers();
    }, "Could not remove the member.");
  };

  const handleUpdateRole = (userId: number, role: "admin" | "user") =>
    state.run(async () => {
      await chatApi.updateParticipantRole(room.id, userId, role);
      await state.loadMembers();
    }, "Could not change the role.");

  const handleLeaveGroup = async () => {
    if (!confirm("Leave this group?")) return;
    const left = await state.run(() => chatApi.leaveChatRoom(room.id, Number(currentUser.id)), "Could not leave the group.");
    if (left) onLeft();
  };

  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>Group Settings</h2>
          <button onClick={onClose} aria-label="Close" className={styles.closeBtn}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        {state.error && <p role="alert" className={styles.alert}>{state.error}</p>}
        <GroupRenameSection value={state.newName} isCreator={state.isCreator} onChange={state.setNewName} onSave={handleSaveName} />
        {state.isAdmin && (
          <GroupInviteSection roomId={room.id} members={state.members} run={state.run} onInvited={state.loadMembers} />
        )}
        <div className={styles.section}>
          <h3 className={styles.sectionLabel}>Members ({state.members.length})</h3>
          <div className={styles.memberList}>
            {state.members.map((member) => (
              <GroupMemberRow
                key={member.id}
                member={member}
                role={state.memberRoles[Number(member.id)] || "user"}
                canManage={state.isAdmin && Number(member.id) !== Number(currentUser.id)}
                onUpdateRole={handleUpdateRole}
                onRemove={handleRemoveMember}
              />
            ))}
          </div>
        </div>
        <button onClick={handleLeaveGroup} className={styles.leaveBtn}>Leave Group</button>
      </div>
    </div>
  );
};
