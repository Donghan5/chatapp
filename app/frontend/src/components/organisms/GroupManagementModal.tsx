import { useState } from "react";
import { ChatRoom } from "../../features/chat/types";
import { User } from "@chatapp/common-types";
import { GroupMembersPanel } from "./group/GroupMembersPanel";
import { GroupSettingsPanel } from "./group/GroupSettingsPanel";
import styles from "./GroupManagementModal.module.css";

interface GroupManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  room: ChatRoom;
  currentUser: User;
  onUpdate: () => void;
}

export const GroupManagementModal = ({
  isOpen, onClose, room, currentUser, onUpdate,
}: GroupManagementModalProps) => {
  const [activeTab, setActiveTab] = useState<"members" | "settings">("members");

  if (!isOpen) return null;

  const isAdmin = room.createdBy?.id === currentUser.id;

  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>Group Info</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={styles.closeBtn}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className={styles.tabs}>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "members" ? styles.tabActive : ""}`.trim()}
            onClick={() => setActiveTab("members")}
          >
            Members
          </button>
          {isAdmin && (
            <button
              type="button"
              className={`${styles.tab} ${activeTab === "settings" ? styles.tabActive : ""}`.trim()}
              onClick={() => setActiveTab("settings")}
            >
              Settings
            </button>
          )}
        </div>

        <div className={styles.body}>
          {activeTab === "members" ? (
            <GroupMembersPanel room={room} currentUser={currentUser} onUpdate={onUpdate} isAdmin={isAdmin} />
          ) : (
            <GroupSettingsPanel room={room} onUpdate={onUpdate} />
          )}
        </div>
      </div>
    </div>
  );
};
