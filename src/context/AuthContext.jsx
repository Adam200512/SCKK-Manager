import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);

// Ezek az Operatív vezetőnek sem járnak automatikusan (a szerveren: DIRECTOR_GRANTED az auth.php-ban)
export const DIRECTOR_GRANTED = ['can_manage_exams', 'can_manage_invoices', 'can_manage_cash'];

export function AuthProvider({ children }) {
  const [user, setUser]               = useState(null);
  const [permissions, setPermissions] = useState(null);
  const [loading, setLoading]         = useState(true);
  const [rankChanged, setRankChanged] = useState(null); // { newRank }
  const [divisions, setDivisions]     = useState([]);   // ['TAXI', 'VONTATÁS']
  const [expiredMessage, setExpiredMessage] = useState('');

  // Betöltés sessionStorage-ból
  useEffect(() => {
    const stored = sessionStorage.getItem('sckk_user');
    if (stored) {
      try {
        const { user: u, permissions: p, divisions: d } = JSON.parse(stored);
        setUser(u);
        setPermissions(p);
        setDivisions(Array.isArray(d) ? d : []);
      } catch {}
    }
    setLoading(false);
  }, []);

  // Rang változás figyelése (Electron IPC)
  useEffect(() => {
    if (!window.electron?.onRankChanged) return;

    const handler = ({ newRank }) => {
      setRankChanged({ newRank });
    };

    window.electron.onRankChanged(handler);
    return () => window.electron.offRankChanged(handler);
  }, []);

  // Részleg változás figyelése (Discord TAXI / VONTATÁS rang)
  useEffect(() => {
    if (!window.electron?.onDivisionsChanged) return;

    const handler = ({ divisions: next }) => {
      const nextDivisions = Array.isArray(next) ? next : [];
      setDivisions(nextDivisions);
      try {
        const stored = JSON.parse(sessionStorage.getItem('sckk_user') || 'null');
        if (stored) {
          sessionStorage.setItem('sckk_user', JSON.stringify({ ...stored, divisions: nextDivisions }));
        }
      } catch {}
    };

    window.electron.onDivisionsChanged(handler);
    return () => window.electron.offDivisionsChanged(handler);
  }, []);

  const login = async () => {
    try {
      const result = await window.electron.login();
      if (result.success) {
        setUser(result.user);
        setPermissions(result.permissions);
        setDivisions(result.divisions || []);
        setRankChanged(null);
        setExpiredMessage('');
        sessionStorage.setItem('sckk_user', JSON.stringify({
          user: result.user,
          permissions: result.permissions,
          divisions: result.divisions || [],
        }));
        return { success: true };
      } else {
        return { success: false, error: result.error };
      }
    } catch (err) {
      return { success: false, error: err.message };
    }
  };

  const logout = useCallback(() => {
    window.electron?.logout?.();
    setUser(null);
    setPermissions(null);
    setDivisions([]);
    setRankChanged(null);
    sessionStorage.removeItem('sckk_user');
  }, []);

  // A szerver lezárta a belépést (lejárt, vagy a tag elvesztette a rangját)
  useEffect(() => {
    if (!window.electron?.onSessionExpired) return;

    const handler = ({ message }) => {
      logout();
      setExpiredMessage(message);
    };

    window.electron.onSessionExpired(handler);
    return () => window.electron.offSessionExpired(handler);
  }, [logout]);

  const refreshUser = useCallback(async () => {
    if (!user) return;
    const result = await window.electron.getUser();
    if (result?.user) {
      setUser(result.user);
      setPermissions(result.permissions);
      sessionStorage.setItem('sckk_user', JSON.stringify({
        user: result.user,
        permissions: result.permissions,
        divisions,
      }));
    }
  }, [user, divisions]);

  // Rang változás után DB-ből frissíti a usert
  const applyRankChange = useCallback(async () => {
    await refreshUser();
    setRankChanged(null);
  }, [refreshUser]);

  const isAdmin = useCallback(() => {
    if (!user) return false;
    return user.rank === 'Igazgató' || user.rank === 'Operatív vezető';
  }, [user]);

  const hasDivision = useCallback((division) => divisions.includes(division), [divisions]);

  const hasPermission = useCallback((perm) => {
    if (!user) return false;
    if (user.rank === 'Igazgató') return true;
    if (user.rank === 'Operatív vezető' && !DIRECTOR_GRANTED.includes(perm)) return true;
    return permissions?.[perm] === 1 || permissions?.[perm] === true;
  }, [user, permissions]);

  return (
    <AuthContext.Provider value={{
      user, permissions, loading,
      divisions, hasDivision,
      rankChanged, expiredMessage,
      login, logout, refreshUser, applyRankChange,
      isAdmin, hasPermission,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
