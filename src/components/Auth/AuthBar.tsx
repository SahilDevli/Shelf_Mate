import { useEffect, useSyncExternalStore } from 'react';
import {
  STORE_AUTH,
  STORE_KEYS,
  getAuthStatus,
  getCurrentCustomer,
  handleAuthCallback,
  isAuthCallback,
  loginWithShopify,
  logout,
  subscribeAuth,
} from '../../services/auth';
import s from './AuthBar.module.scss';

let callbackStarted = false;

export default function AuthBar() {
  const status = useSyncExternalStore(subscribeAuth, getAuthStatus);
  const customer = getCurrentCustomer();

  useEffect(() => {
    if (callbackStarted || !isAuthCallback()) return;
    callbackStarted = true;
    void handleAuthCallback().finally(() =>
      window.history.replaceState({}, '', '/'),
    );
  }, []);

  if (status.state === 'logged_in' && customer) {
    return (
      <div className={s.bar}>
        <span>
          Welcome, {customer.firstName || 'there'}
          {/* {STORE_AUTH[customer.store].label} */}
        </span>
        <button onClick={() => void logout()}>Log out</button>
      </div>
    );
  }

  const busy = status.state === 'logging_in';
  return (
    <div className={s.bar}>
      <span>Log in to save items to your cart:</span>
      {STORE_KEYS.map((k) => (
        <button key={k} disabled={busy} onClick={() => void loginWithShopify(k)}>
          {STORE_AUTH[k].label}
        </button>
      ))}
      {status.state === 'error' && (
        <span className={s.err} role="alert">
          {status.message}
        </span>
      )}
    </div>
  );
}
