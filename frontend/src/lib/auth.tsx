import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getApiMode, getToken, setActiveStoreId, setToken } from './api';
import type { AuthUser, NotificationItem, StoreInfo } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  stores: StoreInfo[];
  activeStoreId: string;
  notifications: NotificationItem[];
  unreadCount: number;
  hasPermission: (code: string) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  switchStore: (storeId: string) => void;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [stores, setStores] = useState<StoreInfo[]>([]);
  const [activeStoreId, setStoreState] = useState<string>('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshNotifications = useCallback(async () => {
    if (!getToken()) return;
    try {
      const data = await api.get<{ unread_count: number; items: NotificationItem[] }>('/notifications');
      setNotifications(data.items);
      setUnreadCount(data.unread_count);
    } catch {
      // ignore transient errors
    }
  }, []);

  const hydrate = useCallback(async () => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    try {
      const me = await api.get<AuthUser>('/auth/me');
      setUser(me);
      setStoreState(me.store_id);
      setActiveStoreId(me.store_id);
      const stList = await api.get<StoreInfo[]>('/settings/stores');
      setStores(stList);
      await refreshNotifications();
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [refreshNotifications]);

  useEffect(() => {
    hydrate();
    const onUnauth = () => {
      setUser(null);
      setToken(null);
    };
    window.addEventListener('optivision:unauthorized', onUnauth);
    return () => window.removeEventListener('optivision:unauthorized', onUnauth);
  }, [hydrate]);

  useEffect(() => {
    if (!user || getApiMode() !== 'remote') return;
    const token = getToken();
    if (!token) return;
    const es = new EventSource(`${api.baseUrl}/realtime/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('update', () => {
      refreshNotifications();
    });
    return () => es.close();
  }, [user, refreshNotifications]);

  const login = async (email: string, password: string) => {
    const res = await api.post<{ access_token: string; user: AuthUser }>('/auth/login', { email, password });
    setToken(res.access_token);
    setActiveStoreId(res.user.store_id);
    setStoreState(res.user.store_id);
    setUser(res.user);
    const stList = await api.get<StoreInfo[]>('/settings/stores');
    setStores(stList);
    await refreshNotifications();
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore
    }
    setToken(null);
    setActiveStoreId(null);
    setUser(null);
  };

  const switchStore = (storeId: string) => {
    setActiveStoreId(storeId);
    setStoreState(storeId);
    refreshNotifications();
  };

  const hasPermission = (code: string) => {
    if (!user) return false;
    return user.roles.includes('OWNER') || user.permissions.includes(code);
  };

  const markNotificationRead = async (id: string) => {
    await api.post(`/notifications/${id}/read`);
    await refreshNotifications();
  };

  const markAllNotificationsRead = async () => {
    await api.post('/notifications/read-all');
    await refreshNotifications();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        stores,
        activeStoreId,
        notifications,
        unreadCount,
        hasPermission,
        login,
        logout,
        switchStore,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
