import { Link } from "react-router-dom";
import { SignUpForm } from "../features/auth/ui/SignUpForm";
import styles from "./AuthPage.module.css";

export const SignUpPage = () => (
  <div className={styles.page}>
    <div className={styles.card}>
      <div className={styles.header}>
        <h1 className={styles.title}>Create Account</h1>
        <p className={styles.subtitle}>Sign up for a new account</p>
      </div>
      <SignUpForm />
      <p className={styles.footer}>
        Already have an account?{" "}
        <Link to="/login" className={styles.link}>
          Log in
        </Link>
      </p>
    </div>
  </div>
);
