import { useState, FormEvent } from "react";
import { useAuth } from "../hooks/useAuth";
import { getSignUpError, MIN_PASSWORD_LENGTH } from "../lib/signUp";
import { Input } from "../../../components/atoms/Input";
import { Button } from "../../../components/atoms/Button";
import styles from "./AuthForm.module.css";

export const SignUpForm = () => {
  const { register, isLoading, error } = useAuth();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const fieldError = getSignUpError({ username, password, confirmPassword });
    setValidationError(fieldError);
    if (fieldError || !email) return;
    register({ email, username: username.trim(), password });
  };

  const shownError = validationError ?? error;

  return (
    <form onSubmit={handleSubmit} className={styles.form}>
      <Input
        id="signup-username"
        label="Username"
        autoComplete="username"
        required
        maxLength={100}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <Input
        id="signup-email"
        label="Email"
        type="email"
        autoComplete="email"
        required
        maxLength={100}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Input
        id="signup-password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        aria-describedby="signup-password-hint"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <p id="signup-password-hint" className={styles.hint}>
        Use at least {MIN_PASSWORD_LENGTH} characters.
      </p>
      <Input
        id="signup-confirm-password"
        label="Confirm Password"
        type="password"
        autoComplete="new-password"
        required
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
      />
      {shownError && (
        <div role="alert" className={styles.alert}>
          {shownError}
        </div>
      )}
      <Button type="submit" size="lg" disabled={isLoading} className={styles.submit}>
        {isLoading ? "Signing up..." : "Sign Up"}
      </Button>
    </form>
  );
};
