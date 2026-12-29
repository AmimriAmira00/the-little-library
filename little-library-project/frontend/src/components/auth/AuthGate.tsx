import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { fetchAuthSession, loginWithPassword, logoutSession } from '../../features/auth/authClient';

interface AuthContextValue {
  enabled: boolean;
  authenticated: boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({ enabled: false, authenticated: true, logout: async () => undefined });

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

/** Optional single-owner gate: only active when AUTH_ENABLED=true on the server. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ loading: boolean; enabled: boolean; authenticated: boolean }>({
    loading: true,
    enabled: false,
    authenticated: true,
  });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchAuthSession().then((session) => {
      if (active) setState({ loading: false, ...session });
    });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const failure = await loginWithPassword(password);
    if (failure) {
      setError(failure);
      setBusy(false);
      return;
    }
    setPassword('');
    setState({ loading: false, enabled: true, authenticated: true });
    setBusy(false);
  };

  const logout = useCallback(async () => {
    await logoutSession();
    setState((current) => ({ ...current, authenticated: false }));
  }, []);

  if (state.loading) {
    return (
      <div className="auth-gate">
        <p role="status">Opening the library…</p>
      </div>
    );
  }

  if (state.enabled && !state.authenticated) {
    return (
      <div className="auth-gate">
        <form className="auth-card" onSubmit={submit}>
          <h1 className="auth-card__title">The Little Library</h1>
          <p className="auth-card__intro">Enter your library password to open the collection.</p>
          <label className="field">
            <span className="field__label">Password</span>
            <input
              className="field__control"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn--brass" type="submit" disabled={busy}>
            {busy ? 'Opening…' : 'Enter the library'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ enabled: state.enabled, authenticated: state.authenticated, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
