import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, refreshSession, setAccessToken, setAuthHandlers, type TokenResponse } from "../api/client";

export type Role = "responsable" | "commercial" | "evaluateur";

export type User = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: string;
  timezone: string;
  avatarUrl?: string | null;
  emailSignature?: string | null;
  notificationPrefs?: Record<string, unknown>;
  lastLoginAt?: string | null;
  salesTarget?: number | null;
  /** Mot de passe provisoire : changement obligatoire avant d'accéder à l'application. */
  mustChangePassword?: boolean;
  /** Double authentification (TOTP) activée. */
  totpEnabled?: boolean;
  createdAt: string;
};

export const ROLE_LABELS: Record<Role, string> = {
  responsable: "Responsable",
  commercial: "Commercial",
  evaluateur: "Évaluateur",
};

type AuthState = {
  status: "loading" | "anonymous" | "authenticated";
  user: User | null;
  login: (email: string, password: string, totpCode?: string) => Promise<User>;
  logout: (everywhere?: boolean) => Promise<void>;
  setSession: (data: TokenResponse) => void;
  setUser: (u: User) => void;
  /** Peut modifier des données (le rôle Évaluateur est en lecture seule). */
  canWrite: boolean;
  isManager: boolean;
  hasRole: (...roles: Role[]) => boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [user, setUser] = useState<User | null>(null);

  const setSession = useCallback((data: TokenResponse) => {
    setAccessToken(data.accessToken);
    setUser(data.user as User);
    setStatus("authenticated");
  }, []);

  const clear = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus("anonymous");
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setAuthHandlers({ unauthorized: clear, refreshed: (d) => setUser(d.user as User) });
    // Au chargement : reprise de session à partir du cookie httpOnly.
    refreshSession().then((ok) => {
      if (!ok) setStatus("anonymous");
      else setStatus("authenticated");
    });
  }, [clear]);

  const login = useCallback(
    async (email: string, password: string, totpCode?: string) => {
      const data = await api.post<TokenResponse>("/auth/login", { email, password, ...(totpCode ? { totpCode } : {}) });
      setSession(data);
      return data.user as User;
    },
    [setSession],
  );

  const logout = useCallback(
    async (everywhere = false) => {
      try {
        await api.post(everywhere ? "/auth/logout-all" : "/auth/logout");
      } finally {
        clear();
      }
    },
    [clear],
  );

  const value = useMemo<AuthState>(() => {
    const role = user?.role;
    return {
      status,
      user,
      login,
      logout,
      setSession,
      setUser,
      canWrite: role === "responsable" || role === "commercial",
      isManager: role === "responsable",
      hasRole: (...roles: Role[]) => !!role && roles.includes(role),
    };
  }, [status, user, login, logout, setSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans <AuthProvider>.");
  return ctx;
}
