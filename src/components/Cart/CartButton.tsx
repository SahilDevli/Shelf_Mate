import { useSyncExternalStore } from 'react';
import {
  closeCart,
  dismissNotice,
  getCartState,
  getTotalCount,
  openCart,
  setLineQuantity,
  STORE_KEYS,
  STORE_LABELS,
  subscribeCart,
} from '../../services/cart';
import s from './Cart.module.scss';

export default function CartButton() {
  const state = useSyncExternalStore(subscribeCart, getCartState);
  const count = getTotalCount(state);
  const filled = STORE_KEYS.filter((k) => (state.carts[k]?.lines.length ?? 0) > 0);

  return (
    <>
      <button
        type="button"
        className={s.fab}
        onClick={openCart}
        aria-label={`Open cart, ${count} ${count === 1 ? 'item' : 'items'}`}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path
            d="M3 4h2l2.4 11h10.2L20 7H6.2M9 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {count > 0 && <span className={s.badge}>{count}</span>}
      </button>

      {state.notice && (
        <div
          className={`${s.toast} ${state.notice.kind === 'error' ? s.toastErr : ''}`}
          role={state.notice.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{state.notice.text}</span>
          <button type="button" onClick={dismissNotice} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {state.open && (
        <>
          <div className={s.scrim} onClick={closeCart} />
          <aside className={s.drawer} role="dialog" aria-label="Shopping cart">
            <header className={s.head}>
              <h2>Your cart</h2>
              <button type="button" onClick={closeCart} aria-label="Close cart">
                ×
              </button>
            </header>

            {filled.length === 0 && <p className={s.empty}>Your cart is empty.</p>}

            {filled.map((k) => {
              const cart = state.carts[k]!;
              return (
                <section key={k} className={s.group} aria-label={`${STORE_LABELS[k]} cart`}>
                  <h3>{STORE_LABELS[k]}</h3>
                  <ul>
                    {cart.lines.map((l) => (
                      <li key={l.id}>
                        {l.imageUrl && <img src={l.imageUrl} alt="" />}
                        <div className={s.info}>
                          <span className={s.title}>{l.title}</span>
                          {l.variantTitle && <span className={s.variant}>{l.variantTitle}</span>}
                          <div className={s.qty}>
                            <button
                              type="button"
                              disabled={state.busy}
                              onClick={() => void setLineQuantity(k, l.id, l.quantity - 1)}
                              aria-label="Decrease quantity"
                            >
                              −
                            </button>
                            <span>{l.quantity}</span>
                            <button
                              type="button"
                              disabled={state.busy}
                              onClick={() => void setLineQuantity(k, l.id, l.quantity + 1)}
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              className={s.remove}
                              disabled={state.busy}
                              onClick={() => void setLineQuantity(k, l.id, 0)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                        <span className={s.price}>{l.total.formatted}</span>
                      </li>
                    ))}
                  </ul>
                  <div className={s.sub}>
                    <span>Subtotal</span>
                    <strong>{cart.subtotal.formatted}</strong>
                  </div>
                  <a className={s.checkout} href={cart.checkoutUrl} target="_blank" rel="noopener noreferrer">
                    Checkout at {STORE_LABELS[k]}
                  </a>
                </section>
              );
            })}
          </aside>
        </>
      )}
    </>
  );
}
