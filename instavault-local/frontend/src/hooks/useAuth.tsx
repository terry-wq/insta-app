import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient, registerUnauthorizedHandler, setAccessToken } from '@/api/client';
import type { SetupStatus, TokenResponse, UserMe } from '@/types';

interface AuthContextValue {
  user: UserMe | null;
  setupStatus: SetupStatus | null;
  isLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  setupAdmin: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserMe | null>(null);
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    setIsLoading(true);
    try {
      const [statusRes, meRes] = await Promise.allSettled([
        apiClient.get<SetupStatus>('/auth/setup-status'),
        apiClient.get<UserMe>('/auth/me'),
      ]);

      if (statusRes.status === 'fulfilled') {
        setSetupStatus(statusRes.value.data);
      }

      if (meRes.status === 'fulfilled') {
        setUser(meRes.value.data);
      } else {
        setUser(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setUser(null);
      queryClient.clear();
    });
    void refreshSession();
  }, [queryClient, refreshSession]);

  const login = useCallback(async (username: string, password: string) => {
    const { data } = await apiClient.post<TokenResponse>('/auth/login', { username, password });
    setAccessToken(data.access_token);
    setUser(data.user);
    setSetupStatus((prev) => (prev ? { ...prev, needs_setup: false } : prev));
  }, []);

  const setupAdmin = useCallback(async (username: string, password: string) => {
    const { data } = await apiClient.post<TokenResponse>('/auth/setup', { username, password });
    setAccessToken(data.access_token);
    setUser(data.user);
    setSetupStatus({
      needs_setup: false,
      admin_username: data.user.username,
      env_password_configured: false,
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  return (
    <AuthContext.Provider
      value={{
        user,
        setupStatus,
        isLoading,
        login,
        setupAdmin,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}
