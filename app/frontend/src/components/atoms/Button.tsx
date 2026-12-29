import React from "react";
import styles from "./Button.module.css";

type ButtonVariant = "primary" | "secondary" | "send" | "danger" | "ghost";
type ButtonSize = "sm" | "md" | "lg" | "icon";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = ({
  variant = "primary",
  size = "md",
  onClick,
  children,
  className = "",
  disabled,
  ...props
}: ButtonProps) => (
  <button
    className={`${styles.button} ${styles[variant]} ${styles[size]} ${className}`.trim()}
    onClick={onClick}
    disabled={disabled}
    {...props}
  >
    {children}
  </button>
);
