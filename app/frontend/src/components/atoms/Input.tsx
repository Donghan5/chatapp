import React, { forwardRef, ReactNode, useId } from "react";
import styles from "./Input.module.css";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  containerClassName?: string;
  leftIcon?: ReactNode;
  variant?: "outline" | "filled" | "ghost";
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, containerClassName = "", className = "", leftIcon, variant = "outline", id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const variantClass =
      variant === "outline" && error ? styles.outlineError : styles[variant];

    return (
      <div className={`${styles.wrapper} ${containerClassName}`.trim()}>
        {label && (
          <label htmlFor={inputId} className={styles.label}>
            {label}
          </label>
        )}
        <div className={styles.field}>
          {leftIcon && <div className={styles.leftIcon}>{leftIcon}</div>}
          <input
            ref={ref}
            id={inputId}
            className={`${styles.input} ${variantClass} ${leftIcon ? styles.withIcon : ""} ${className}`.trim()}
            {...props}
          />
        </div>
        {error && <p className={styles.error}>{error}</p>}
      </div>
    );
  },
);

Input.displayName = "Input";
