import { useState } from "react";
import { User } from "@chatapp/common-types";
import { Avatar } from "../atoms/Avatar";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import { AvatarUploadModal } from "./AvatarUploadModal";
import styles from "./ProfileModal.module.css";

interface ProfileModalProps {
  user: User;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (updates: Partial<User>) => void;
}

export const ProfileModal = ({ user, isOpen, onClose, onUpdate }: ProfileModalProps) => {
  const [name, setName] = useState(user.name);
  const [isAvatarModalOpen, setIsAvatarModalOpen] = useState(false);

  if (!isOpen) return null;

  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>My Profile</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={styles.closeBtn}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className={styles.avatarSection}>
          <Avatar src={user.avatarUrl} name={user.name} size="xl" />
          <Button variant="secondary" size="sm" onClick={() => setIsAvatarModalOpen(true)}>
            Change Photo
          </Button>
        </div>

        <div className={styles.fields}>
          <div>
            <span className={styles.fieldLabel}>Email</span>
            <p className={styles.readonlyValue}>{user.email}</p>
          </div>
          <Input
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter your name"
          />
        </div>

        <div className={styles.footer}>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onUpdate({ name })}>Save Changes</Button>
        </div>
      </div>

      <AvatarUploadModal
        isOpen={isAvatarModalOpen}
        onClose={() => setIsAvatarModalOpen(false)}
        user={user}
        onUploadSuccess={(avatarUrl) => {
          onUpdate({ avatarUrl });
          setIsAvatarModalOpen(false);
        }}
      />
    </div>
  );
};
