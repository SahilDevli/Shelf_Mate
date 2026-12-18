import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import AdminLogin from './AdminLogin';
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
import { useAdminSession, type AdminStore } from '../../context/AdminSessionContext';
import s from './AuthBar.module.scss';

let callbackStarted = false;

/** `shopperSlot` renders the remembered-shopper badge for customers and visitors (not in admin mode). */
export default function AuthBar({ shopperSlot }: { shopperSlot?: ReactNode } = {}) {
  const status = useSyncExternalStore(subscribeAuth, getAuthStatus);
  const customer = getCurrentCustomer();
  const admin = useAdminSession();
  const [loginStore, setLoginStore] = useState<AdminStore | null>(null);
  const loginModal = loginStore && (
    <AdminLogin defaultStore={loginStore} onClose={() => setLoginStore(null)} />
  );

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
        {shopperSlot}
        <button onClick={() => void logout()}>Log out</button>
        <button
          className={s.adminLink}
          onClick={() => setLoginStore(customer.store)}
          type="button"
        >
          Store admin
        </button>
        {loginModal}
      </div>
    );
  }

  const busy = status.state === 'logging_in';
  return (
    <div className={s.bar}>


      {/* <span>Log in to save items to your cart:</span> */}

      <button
        className={s.adminLink}
        onClick={() => setLoginStore('urbanthread')}
        type="button"
        >
        Store admin
      </button>
      <br />
      {shopperSlot}

      {loginModal}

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
