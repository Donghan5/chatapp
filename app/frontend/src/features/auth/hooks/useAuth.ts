import { useState, useEffect, type Dispatch, type SetStateAction } from "react";
import { useNavigate } from "react-router-dom";
import { authApi } from "../api/authApi";
import type { LoginRequest, RegisterRequest } from "../types";
import { endSession, isSessionRejected, startSession } from "../lib/session";
import { User } from "@chatapp/common-types";

const extractAuthError = (err: unknown, fallback: string): string => {
  const message = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  if (Array.isArray(message)) return message.join(". ");
  return message || fallback;
};

const useRestoreSession = (
  setUser: Dispatch<SetStateAction<User | null>>,
  setIsLoading: Dispatch<SetStateAction<boolean>>,
) => {
  useEffect(() => {
    const restore = async () => {
      if (!localStorage.getItem("jwtToken")) {
        setIsLoading(false);
        return;
      }
      try {
        setUser(await authApi.getMe());
      } catch (error) {
        if (isSessionRejected(error)) endSession();
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };
    void restore();
  }, [setUser, setIsLoading]);
};

interface AuthStateSetters {
  setUser: Dispatch<SetStateAction<User | null>>;
  setIsLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  navigate: ReturnType<typeof useNavigate>;
}

const createAuthSubmit = ({ setUser, setIsLoading, setError, navigate }: AuthStateSetters) =>
  async (
    request: () => Promise<{ accessToken?: string; user: User }>,
    fallbackError: string,
  ) => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await request();
      if (response.accessToken) startSession(response.accessToken);
      setUser(response.user);
      navigate("/dashboard");
    } catch (err) {
      setError(extractAuthError(err, fallbackError));
    } finally {
      setIsLoading(false);
    }
  };

export const useAuth = () => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useRestoreSession(setUser, setIsLoading);
  const submit = createAuthSubmit({ setUser, setIsLoading, setError, navigate });

  const logout = async () => {
    try {
      endSession();
      setUser(null);
      navigate("/login");
    } catch {
      setError("Failed to logout");
    }
  };

  return {
    user,
    isLoading,
    error,
    login: (data: LoginRequest) => submit(() => authApi.login(data), "Login failed"),
    register: (data: RegisterRequest) => submit(() => authApi.register(data), "Registration failed"),
    logout,
  };
};
