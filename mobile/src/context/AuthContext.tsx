import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  api,
  loadSavedServerUrl,
  loadSavedToken,
  saveServerUrl,
  saveToken,
} from '../api/client';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  serverUrl: string;
  loading: boolean;
  updateServerUrl: (url: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  pinLogin: (pin: string, email?: string) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string>('http://10.0.2.2:4000');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [url, savedToken] = await Promise.all([
          loadSavedServerUrl(),
          loadSavedToken(),
        ]);
        setServerUrl(url);
        if (savedToken) {
          setToken(savedToken);
          const me = await api.me();
          setUser(me.user);
        }
      } catch {
        await saveToken(null);
        setToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const updateServerUrl = async (url: string) => {
    const normalized = await saveServerUrl(url);
    setServerUrl(normalized);
  };

  const login = async (email: string, password: string) => {
    const res = await api.login({ email, password }, serverUrl);
    await saveToken(res.token);
    setToken(res.token);
    setUser(res.user);
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await api.register({ name, email, password }, serverUrl);
    await saveToken(res.token);
    setToken(res.token);
    setUser(res.user);
  };

  const pinLogin = async (pin: string, email?: string) => {
    const res = await api.pinLogin({ pin, email }, serverUrl);
    await saveToken(res.token);
    setToken(res.token);
    setUser(res.user);
  };

  const refreshUser = async () => {
    if (!token) return;
    const me = await api.me();
    setUser(me.user);
  };

  const logout = async () => {
    await saveToken(null);
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        serverUrl,
        loading,
        updateServerUrl,
        login,
        register,
        pinLogin,
        refreshUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
