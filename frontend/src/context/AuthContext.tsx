import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authApi, configApi, getStoredToken, setStoredToken } from '../services/api';
import type { PublicConfig, User } from '../types';

interface AuthContextValue {
  user: User | null;
  publicConfig: PublicConfig | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string, rememberMe: boolean) => Promise<User>;
  register: (data: {
    full_name: string;
    email: string;
    password: string;
    confirm_password: string;
    accept_terms: boolean;
  }) => Promise<User>;
  googleLogin: (idToken: string, rememberMe?: boolean) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { i18n } = useTranslation();
  const [user, setUser] = useState<User | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const syncLanguage = useCallback(
    (lang?: string) => {
      if (lang && ['en', 'hi', 'te'].includes(lang)) {
        i18n.changeLanguage(lang);
        localStorage.setItem('sg_language', lang);
      }
    },
    [i18n],
  );

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const u = await authApi.me();
      setUser(u);
      syncLanguage(u.language);
      return u;
    } catch {
      setUser(null);
      return null;
    }
  }, [syncLanguage]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const cfg = await configApi.getPublicConfig();
        if (active) setPublicConfig(cfg);
      } catch {
        // Ignore config error if backend offline initially
      }
      // Attempt session restoration (works via stored token or HttpOnly cookie)
      const hasToken = Boolean(getStoredToken());
      try {
        if (hasToken || document.cookie.includes('sg_csrf_token')) {
          const u = await authApi.me();
          if (active) {
            setUser(u);
            syncLanguage(u.language);
          }
        }
      } catch {
        if (active) {
          setUser(null);
          setStoredToken(null);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [syncLanguage]);

  const login = async (email: string, password: string, rememberMe: boolean) => {
    const res = await authApi.login({ email, password, remember_me: rememberMe });
    setStoredToken(res.access_token, rememberMe);
    setUser(res.user);
    syncLanguage(res.user.language);
    return res.user;
  };

  const register = async (data: {
    full_name: string;
    email: string;
    password: string;
    confirm_password: string;
    accept_terms: boolean;
  }) => {
    const res = await authApi.register(data);
    setStoredToken(res.access_token, true);
    setUser(res.user);
    syncLanguage(res.user.language);
    return res.user;
  };

  const googleLogin = async (idToken: string, rememberMe = false) => {
    const res = await authApi.googleOAuth(idToken, rememberMe);
    setStoredToken(res.access_token, rememberMe);
    setUser(res.user);
    syncLanguage(res.user.language);
    return res.user;
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session even if request fails
    }
    setStoredToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        publicConfig,
        isLoading,
        isAuthenticated: Boolean(user),
        login,
        register,
        googleLogin,
        logout,
        refreshUser,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
