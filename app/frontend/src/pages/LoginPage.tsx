import { Link } from "react-router-dom";
import { LoginForm } from "../features/auth/ui/LoginForm";
import styles from "./AuthPage.module.css";

export const LoginPage = () => (
  <div className={styles.page}>
    <div className={styles.card}>
      <div className={styles.header}>
        <h1 className={styles.title}>Welcome back</h1>
        <p className={styles.subtitle}>Log in to your account</p>
      </div>
      <LoginForm />
      <p className={styles.footer}>
        Don&apos;t have an account?{" "}
        <Link to="/signup" className={styles.link}>
          Sign up
        </Link>
      </p>
    </div>
  </div>
);
