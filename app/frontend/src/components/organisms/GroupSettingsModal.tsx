import { useState, useEffect } from "react";
import { User } from "@chatapp/common-types";
import { ChatRoom } from "../../features/chat/types";
import { chatApi } from "../../features/chat/api/chatApi";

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
    <div className="mb-6">
      <h3 className="font-semibold mb-2">Invite Member</h3>
      <div className="flex gap-2 mb-2">
        <input
          type="text"
          value={inviteUsername}
          onChange={(e) => setInviteUsername(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSearch()}
          placeholder="Search email or username..."
          className="flex-1 px-3 py-2 border rounded-md"
        />
        <button onClick={handleSearch} className="px-3 py-2 bg-gray-100 rounded-md">🔍</button>
      </div>
      {searchResults.length > 0 && (
        <div className="border rounded-md max-h-32 overflow-y-auto">
          {searchResults.map((user) => (
            <div key={user.id} className="flex justify-between p-2 hover:bg-gray-50">
              <span>{user.username}</span>
              <button onClick={() => handleInvite(Number(user.id))} className="text-blue-500 text-sm">+ Add</button>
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
  <div className="flex items-center justify-between p-2 bg-gray-50 rounded">
    <div className="flex items-center gap-2">
      <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center">
        {member.avatarUrl ? (
          <img src={member.avatarUrl} alt="" className="w-full h-full object-cover rounded-full" />
        ) : (
          member.username?.[0] || "?"
        )}
      </div>
      <span className="text-sm">{member.username}</span>
      {role === "admin" && <span className="text-xs text-blue-500">Admin</span>}
    </div>
    {canManage && (
      <div className="flex gap-2">
        <select
          value={role}
          onChange={(e) => onUpdateRole(Number(member.id), e.target.value as "admin" | "user")}
          className="text-xs px-2 py-1 border rounded"
        >
          <option value="user">User</option>
          <option value="admin">Admin</option>
        </select>
        <button onClick={() => onRemove(Number(member.id))} className="text-red-500 text-sm">Remove</button>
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
  <div className="mb-6">
    <label className="block text-sm font-medium mb-2">Group Name</label>
    <div className="flex gap-2">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={!isCreator}
        className="flex-1 px-3 py-2 border rounded-md disabled:bg-gray-100"
      />
      {isCreator && (
        <button onClick={onSave} className="px-4 py-2 bg-blue-500 text-white rounded-md">Save</button>
      )}
    </div>
  </div>
);

export const GroupSettingsModal = ({
  onClose,
  room,
  currentUser,
  onRoomChanged,
  onLeft,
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
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-6 w-96 max-h-[80vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl font-bold">Group Settings</h2>
          <button onClick={onClose} aria-label="Close" className="text-gray-500 hover:text-gray-700 text-2xl">×</button>
        </div>
        {state.error && <p role="alert" className="mb-4 text-sm text-red-600">{state.error}</p>}
        <GroupRenameSection value={state.newName} isCreator={state.isCreator} onChange={state.setNewName} onSave={handleSaveName} />
        {state.isAdmin && (
          <GroupInviteSection roomId={room.id} members={state.members} run={state.run} onInvited={state.loadMembers} />
        )}
        <div className="mb-6">
          <h3 className="font-semibold mb-2">Members ({state.members.length})</h3>
          <div className="space-y-2 max-h-48 overflow-y-auto">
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
        <button onClick={handleLeaveGroup} className="w-full py-2 bg-red-500 text-white rounded-md">Leave Group</button>
      </div>
    </div>
  );
};
