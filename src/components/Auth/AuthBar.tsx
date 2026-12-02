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
import { useAdminSession } from '../../context/AdminSessionContext';
import s from './AuthBar.module.scss';

let callbackStarted = false;

type AdminStore = 'urbanthread' | 'glowlab';

function parseAdminStore(input: string): AdminStore | null {
  const value = input.trim().toLowerCase();
  if (value === 'urbanthread' || value === 'glowlab') return value;
  return null;
}

async function openAdminLogin(
  defaultStore: AdminStore,
  login: (store: AdminStore, password: string) => Promise<void>,
) {
  const storeInput = window.prompt(
    'Enter admin store: urbanthread or glowlab',
    defaultStore,
  );
  if (!storeInput) return;
  const store = parseAdminStore(storeInput);
  if (!store) {
    window.alert('Please enter either urbanthread or glowlab.');
    return;
  }

  const password = window.prompt('Enter admin password');
  if (!password) {
    window.alert('Admin password is required.');
    return;
  }

  try {
    await login(store, password);
    window.alert('Admin mode enabled. You can now ask admin questions in chat.');
  } catch (e) {
    window.alert(e instanceof Error ? e.message : 'Admin login failed.');
  }
}

export default function AuthBar() {
  const status = useSyncExternalStore(subscribeAuth, getAuthStatus);
  const customer = getCurrentCustomer();
  const admin = useAdminSession();

  useEffect(() => {
    if (callbackStarted || !isAuthCallback()) return;
    callbackStarted = true;
    void handleAuthCallback().finally(() =>
      window.history.replaceState({}, '', '/'),
    );
  }, []);

  if (admin.isAdmin && admin.profile) {
    return (
      <div className={s.bar}>
        <span>
          Admin mode · {admin.profile.storeName}
        </span>
        {/* <a href="#admin">Dashboard</a> */}
        {/* <a href="#">Chat</a> */}
        <button
          onClick={() =>
            void admin.logout().finally(() => {
              // Full refresh after admin logout.
              window.location.assign('/');
            })
          }
          type="button"
        >
          Log out as admin
        </button>
      </div>
    );
  }

  if (status.state === 'logged_in' && customer) {
    return (
      <div className={s.bar}>
        <span>
          Welcome, {customer.firstName}
        </span>
        <button onClick={() => void logout()}>Log out</button>
        <button
          className={s.adminLink}
          onClick={() => void openAdminLogin(customer.store, admin.login)}
          type="button"
        >
          Store admin
        </button>
      </div>
    );
  }

  const busy = status.state === 'logging_in';
  return (
    <div className={s.bar}>

      <span>Log in to save items to your cart:</span>

      <button
        className={s.adminLink}
        onClick={() => void openAdminLogin('urbanthread', admin.login)}
        type="button"
      >
        Store admin
      </button>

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
