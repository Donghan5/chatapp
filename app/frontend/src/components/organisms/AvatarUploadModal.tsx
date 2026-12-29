import { useState, useRef, useEffect } from "react";
import { Avatar } from "../atoms/Avatar";
import { Button } from "../atoms/Button";
import { userApi } from "../../features/users/api/userApi";
import { User } from "@chatapp/common-types";
import styles from "./AvatarUploadModal.module.css";

interface AvatarUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  onUploadSuccess: (avatarUrl: string) => void;
}

export const AvatarUploadModal = ({ isOpen, onClose, user, onUploadSuccess }: AvatarUploadModalProps) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setSelectedFile(null);
      setPreviewUrl(null);
    }
  }, [isOpen]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setIsUploading(true);
    try {
      const avatarUrl = await userApi.uploadAvatar(selectedFile);
      onUploadSuccess(avatarUrl);
      onClose();
    } catch (error) {
      console.error("Error uploading avatar:", error);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog}>
        <div className={styles.header}>
          <h2 className={styles.title}>Change Profile Photo</h2>
          <button type="button" onClick={onClose} disabled={isUploading} aria-label="Close" className={styles.closeBtn}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className={styles.preview}>
          <Avatar src={previewUrl || user.avatarUrl} name={user.name || user.email?.split("@")[0] || "?"} size="xl" />
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept="image/png, image/jpeg, image/jpg, image/webp"
            className={styles.hiddenInput}
          />
          {!selectedFile ? (
            <Button variant="secondary" onClick={() => fileInputRef.current?.click()}>Select Image</Button>
          ) : (
            <p className={styles.fileName}>{selectedFile.name}</p>
          )}
        </div>
        <div className={styles.footer}>
          <Button variant="ghost" onClick={onClose} disabled={isUploading}>Cancel</Button>
          <Button variant="primary" onClick={handleUpload} disabled={!selectedFile || isUploading}>
            {isUploading ? "Uploading..." : "Save photo"}
          </Button>
        </div>
      </div>
    </div>
  );
};
