'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { apiClient, ApiError } from './api-client';

export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  cover_image?: string | null;
  job_title?: string | null;
  department?: string | null;
  location?: string | null;
  website?: string | null;
  social_links?: {
    github?: string;
    linkedin?: string;
    twitter?: string;
  } | null;
  work_status?: 'WORKING' | 'BUSY' | 'AWAY' | string;
  bio?: string | null;
  timezone?: string;
  language?: string;
  phone?: string | null;
  theme?: string;
  status: string;
  has_password?: boolean;
  google_id?: string | null;
  created_at?: string;
}

export interface OtpDispatchResponse {
  message?: string;
  email?: string;
  deliveryChannel?: 'smtp' | 'brevo' | 'console';
  warning?: string;
}

export interface GoogleOtpChallenge {
  requiresOtp: true;
  email: string;
  warning?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  loginWithGoogle: (credential: string, otp?: string) => Promise<GoogleOtpChallenge | undefined>;
  sendRegisterOtp: (email: string, name?: string) => Promise<OtpDispatchResponse>;
  verifyRegisterOtp: (data: { name: string; email: string; password: string; otp: string }) => Promise<void>;
  forgotPassword: (email: string) => Promise<OtpDispatchResponse>;
  resetPassword: (email: string, otp: string, newPassword: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  updateUser: (data: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function getSafeRedirectUrl(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get('redirect');
    if (redirect && redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.includes('\\')) {
      return redirect;
    }
  }
  return '/dashboard';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '';
  const [sessionError, setSessionError] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const isPublicRoute =
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/invite');

  const logout = useCallback(() => {
    localStorage.removeItem('planify_token');
    setSessionError('');
    setToken(null);
    setUser(null);
    if (
      typeof window !== 'undefined' &&
      window.location.pathname !== '/' &&
      !window.location.pathname.startsWith('/login') &&
      !window.location.pathname.startsWith('/register') &&
      !window.location.pathname.startsWith('/invite') &&
      !window.location.pathname.startsWith('/forgot-password')
    ) {
      window.location.href = '/login';
    }
  }, []);

  const refreshUser = useCallback(async () => {
    setSessionError('');
    const savedToken = localStorage.getItem('planify_token');
    if (!savedToken) {
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    try {
      const response = await apiClient<User>('/users/profile');
      if (response.success && response.data) {
        setUser(response.data);
        setToken(savedToken);
      } else {
        // Fallback to /auth/me if needed
        const authMeRes = await apiClient<User>('/auth/me');
        if (authMeRes.success && authMeRes.data) {
          setUser(authMeRes.data);
          setToken(savedToken);
        } else {
          logout();
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        logout();
      } else {
        setToken(savedToken);
        setSessionError('Không thể kết nối máy chủ. Vui lòng thử lại.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await apiClient<{ user: User; accessToken: string }>('/auth/login', {
      data: { email, password },
    });

    if (res.data?.accessToken) {
      localStorage.setItem('planify_token', res.data.accessToken);
      setSessionError('');
      setToken(res.data.accessToken);
      setUser(res.data.user);
    }
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await apiClient<{ user: User; accessToken: string }>('/auth/register', {
      data: { name, email, password },
    });

    if (res.data?.accessToken) {
      localStorage.setItem('planify_token', res.data.accessToken);
      setSessionError('');
      setToken(res.data.accessToken);
      setUser(res.data.user);
    }
  };

  const loginWithGoogle = useCallback(async (credential: string, otp?: string) => {
    const res = await apiClient<GoogleOtpChallenge | {
      requiresOtp?: false; user: User; accessToken?: string; token?: string;
    }>('/auth/google', {
      data: { credential, otp },
    });

    if (res.data?.requiresOtp) return res.data;

    const authToken = res.data?.accessToken || res.data?.token;
    if (authToken) {
      localStorage.setItem('planify_token', authToken);
      setSessionError('');
      setToken(authToken);
      if (res.data?.user) {
        setUser(res.data.user);
      }
      if (typeof window !== 'undefined') {
        window.location.href = getSafeRedirectUrl();
      }
    }
  }, []);

  const sendRegisterOtp = async (email: string, name?: string): Promise<OtpDispatchResponse> => {
    const res = await apiClient<OtpDispatchResponse>('/auth/send-register-otp', {
      data: { email, name },
    });
    return res.data || {};
  };

  const verifyRegisterOtp = async (data: { name: string; email: string; password: string; otp: string }) => {
    const res = await apiClient<{ user: User; accessToken?: string; token?: string }>('/auth/verify-register-otp', {
      data,
    });

    const authToken = res.data?.accessToken || res.data?.token;
    if (authToken) {
      localStorage.setItem('planify_token', authToken);
      setSessionError('');
      setToken(authToken);
      if (res.data?.user) {
        setUser(res.data.user);
      }
    }
  };

  const forgotPassword = async (email: string): Promise<OtpDispatchResponse> => {
    const res = await apiClient<OtpDispatchResponse>('/auth/forgot-password', {
      data: { email },
    });
    return res.data || {};
  };

  const resetPassword = async (email: string, otp: string, newPassword: string) => {
    const res = await apiClient<{ user: User; accessToken?: string; token?: string }>('/auth/reset-password', {
      data: { email, otp, newPassword },
    });

    const authToken = res.data?.accessToken || res.data?.token;
    if (authToken) {
      localStorage.setItem('planify_token', authToken);
      setSessionError('');
      setToken(authToken);
      if (res.data?.user) {
        setUser(res.data.user);
      }
    }
  };

  const updateUser = (data: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...data } : null));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        login,
        register,
        loginWithGoogle,
        sendRegisterOtp,
        verifyRegisterOtp,
        forgotPassword,
        resetPassword,
        logout,
        refreshUser,
        updateUser,
      }}
    >
      {sessionError && !isPublicRoute ? (
        <div
          role="alert"
          className="m-6 rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-slate-900 dark:text-amber-100 flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          <span>{sessionError}</span>
          <button
            type="button"
            className="underline font-medium cursor-pointer"
            onClick={() => {
              void refreshUser();
            }}
          >
            Thử lại
          </button>
          <button
            type="button"
            className="underline font-medium text-rose-700 dark:text-rose-400 cursor-pointer"
            onClick={() => {
              localStorage.removeItem('planify_token');
              setToken(null);
              setUser(null);
              setSessionError('');
              if (typeof window !== 'undefined') {
                window.location.href = '/login';
              }
            }}
          >
            Đăng xuất
          </button>
        </div>
      ) : (
        children
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
