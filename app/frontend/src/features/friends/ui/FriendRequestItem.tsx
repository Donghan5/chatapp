import { User } from "@chatapp/common-types";
import { Avatar } from "../../../components/atoms/Avatar";
import { Button } from "../../../components/atoms/Button";
import styles from "./FriendRequestItem.module.css";

interface FriendRequestItemProps {
  user: User;
  type: "received" | "sent";
  onAccept?: () => void;
  onReject?: () => void;
  onCancel?: () => void;
}

export const FriendRequestItem = ({ user, type, onAccept, onReject, onCancel }: FriendRequestItemProps) => (
  <div className={styles.row}>
    <Avatar src={user.avatarUrl} name={user.username || "?"} size="md" />
    <div className={styles.info}>
      <h3 className={styles.name}>{user.username || "Unknown User"}</h3>
      <p className={styles.email}>{user.email}</p>
    </div>
    <div className={styles.actions}>
      {type === "received" ? (
        <>
          <Button
            size="sm"
            variant="primary"
            onClick={(e) => {
              e.stopPropagation();
              onAccept?.();
            }}
          >
            Confirm
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={(e) => {
              e.stopPropagation();
              onReject?.();
            }}
          >
            Delete
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          onClick={(e) => {
            e.stopPropagation();
            onCancel?.();
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  </div>
);
