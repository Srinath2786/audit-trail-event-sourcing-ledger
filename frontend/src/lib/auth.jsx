import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, TOKEN_KEY } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) return;
    get('/auth/me').then((d) => setUser(d.user)).catch(() => localStorage.removeItem(TOKEN_KEY)).finally(() => setLoading(false));
  }, []);

  const finish = useCallback((data) => { localStorage.setItem(TOKEN_KEY, data.token); setUser(data.user); }, []);
  const login = useCallback(async (email, password) => finish(await post('/auth/login', { email, password })), [finish]);
  const register = useCallback(async (name, email, password) => finish(await post('/auth/register', { name, email, password })), [finish]);
  const logout = useCallback(() => { localStorage.removeItem(TOKEN_KEY); setUser(null); }, []);

  const value = useMemo(() => ({
    user, loading, login, register, logout,
    canWrite: user?.role === 'ADMIN' || user?.role === 'OPERATOR',
    isAdmin: user?.role === 'ADMIN',
  }), [user, loading, login, register, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
