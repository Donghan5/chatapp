import React from "react";
import styles from "./Avatar.module.css";

type AvatarSize = "sm" | "md" | "lg" | "xl";

interface AvatarProps {
  src?: string | null;
  alt?: string;
  name?: string;
  size?: AvatarSize;
  className?: string;
}

export const Avatar = ({
  src,
  alt = "avatar",
  name = "?",
  size = "md",
  className = "",
}: AvatarProps) => {
  const [imageError, setImageError] = React.useState(false);
  const sizeClass = styles[size] || styles.md;

  if (src && !imageError) {
    return (
      <img
        src={src}
        alt={alt}
        onError={() => setImageError(true)}
        className={`${styles.avatar} ${sizeClass} ${className}`.trim()}
      />
    );
  }

  return (
    <div className={`${styles.fallback} ${sizeClass} ${className}`.trim()}>
      {name.charAt(0).toUpperCase()}
    </div>
  );
};
