import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type AdminStore = 'urbanthread' | 'glowlab';
export type AdminProfile = {
  store: AdminStore;
  storeName: string;
  staffName: string;
};

const ADMIN_ENABLED_KEY = 'shelfmate.admin.enabled';
const ADMIN_STORE_KEY = 'shelfmate.admin.store';
const ADMIN_PASS_KEY = 'shelfmate.admin.password';

const STORE_LABELS: Record<AdminStore, string> = {
  urbanthread: 'UrbanThread',
  glowlab: 'GlowLab',
};

type AdminSessionContextValue = {
  profile: AdminProfile | null;
  loading: boolean;
  error: string | null;
  isAdmin: boolean;
  login: (store: AdminStore, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  clearError: () => void;
};

const AdminSessionContext = createContext<AdminSessionContextValue | null>(null);

export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<AdminProfile | null>(() => {
    try {
      if (localStorage.getItem(ADMIN_ENABLED_KEY) !== '1') return null;
      const store = localStorage.getItem(ADMIN_STORE_KEY);
      if (store === 'urbanthread' || store === 'glowlab') {
        return { store, storeName: STORE_LABELS[store], staffName: 'Admin' };
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [loading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    return;
  }, []);

  const login = useCallback(async (store: AdminStore, password: string) => {
    const expected = 'sahil@123';
    if (password !== expected) {
      throw new Error('Incorrect admin password.');
    }
    try {
      localStorage.setItem(ADMIN_ENABLED_KEY, '1');
      localStorage.setItem(ADMIN_STORE_KEY, store);
      localStorage.setItem(ADMIN_PASS_KEY, password);
    } catch {
      // ignore localStorage failures
    }
    setProfile({ store, storeName: STORE_LABELS[store], staffName: 'Admin' });
    setError(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      localStorage.removeItem(ADMIN_ENABLED_KEY);
      localStorage.removeItem(ADMIN_STORE_KEY);
      localStorage.removeItem(ADMIN_PASS_KEY);
    } catch {
      // ignore localStorage failures
    }
    setProfile(null);
    setError(null);
  }, []);

  const value = useMemo<AdminSessionContextValue>(() => ({
    profile,
    loading,
    error,
    isAdmin: profile !== null,
    login,
    logout,
    refresh,
    clearError: () => setError(null),
  }), [profile, loading, error, login, logout, refresh]);

  return <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>;
}

export function useAdminSession() {
  const ctx = useContext(AdminSessionContext);
  if (!ctx) throw new Error('useAdminSession must be used within AdminSessionProvider');
  return ctx;
}
