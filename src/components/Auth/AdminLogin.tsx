import { useState, type FormEvent } from 'react';
import { useAdminSession, type AdminStore } from '../../context/AdminSessionContext';
import s from './AdminLogin.module.scss';

type Props = {
  defaultStore: AdminStore;
  onClose: () => void;
};

export default function AdminLogin({ defaultStore, onClose }: Props) {
  const admin = useAdminSession();
  const [store, setStore] = useState<AdminStore>(defaultStore);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) {
      setError('Admin password is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await admin.login(store, password);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin login failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.overlay} onClick={onClose}>
      <form
        className={s.modal}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void submit(e)}
        role="dialog"
        aria-modal="true"
        aria-label="Admin login"
      >
        <h2>Admin login</h2>
        <label>
          Store
          <select value={store} onChange={(e) => setStore(e.target.value as AdminStore)}>
            <option value="urbanthread">UrbanThread</option>
            <option value="glowlab">GlowLab</option>
          </select>
        </label>
        <label>
          Password
          <div className={s.passwordWrap}>
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              autoFocus
              onChange={(e) => setPassword(e.target.value)}
            />
            <span
              className={s.toggle}
              onClick={(e) => {
                e.preventDefault();
                setShowPassword((v) => !v);
              }}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </span>
          </div>
        </label>
        {error && <p className={s.err} role="alert">{error}</p>}
        <div className={s.actions}>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy}>Log in</button>
        </div>
      </form>
    </div>
  );
}
