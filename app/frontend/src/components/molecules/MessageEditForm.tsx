import { FormEvent, useState } from "react";
import { Button } from "../atoms/Button";
import { Input } from "../atoms/Input";
import styles from "./MessageEditForm.module.css";

interface MessageEditFormProps {
  initialContent: string;
  // Resolves false when saving failed, so the text stays in the form.
  onSave: (content: string) => Promise<boolean>;
  onClose: () => void;
}

export const MessageEditForm = ({ initialContent, onSave, onClose }: MessageEditFormProps) => {
  const [content, setContent] = useState(initialContent);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || isSaving) return;
    if (trimmed === initialContent) return onClose();

    setIsSaving(true);
    const saved = await onSave(trimmed);
    setIsSaving(false);
    if (saved) onClose();
  };

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className={styles.form}
    >
      <Input
        autoFocus
        aria-label="Edit message"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        className={styles.input}
      />
      <Button type="submit" size="sm" disabled={isSaving || !content.trim()}>Save</Button>
      <Button type="button" variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
    </form>
  );
};
