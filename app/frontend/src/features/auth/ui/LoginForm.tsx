import { useState, FormEvent } from "react";
import { useAuth } from "../hooks/useAuth";
import { Input } from "../../../components/atoms/Input";
import { Button } from "../../../components/atoms/Button";
import styles from "./AuthForm.module.css";

export const LoginForm = () => {
  const { login, isLoading, error } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    login({ email, password });
  };

  return (
    <form onSubmit={handleSubmit} className={styles.form}>
      <Input
        label="Email"
        type="email"
        value={email}
        placeholder="user@example.com"
        onChange={(e) => setEmail(e.target.value)}
      />
      <Input
        label="Password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && (
        <div role="alert" className={styles.alert}>
          {error}
        </div>
      )}
      <Button
        type="submit"
        size="lg"
        variant="primary"
        disabled={isLoading || !email || !password}
        className={styles.submit}
      >
        {isLoading ? "Logging in..." : "Login"}
      </Button>
    </form>
  );
};
