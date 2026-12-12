import {
  cartCreate,
  cartLinesAdd,
  cartLinesRemove,
  cartLinesUpdate,
  fetchCart,
  StorefrontError,
  type LineInput,
  type StorefrontCart,
} from './storefrontClient';
import {
  isStorefrontConfigured,
  STORE_KEYS,
  STORE_LABELS,
  type StoreKey,
} from './storefrontConfig';

/* ---------------------------------- state --------------------------------- */

export interface CartNotice {
  kind: 'success' | 'error';
  text: string;
}

export interface CartState {
  carts: Partial<Record<StoreKey, StorefrontCart>>;
  open: boolean;
  busy: boolean;
  notice: CartNotice | null;
}

let state: CartState = { carts: {}, open: false, busy: false, notice: null };
const listeners = new Set<() => void>();

function setState(patch: Partial<CartState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const subscribeCart = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getCartState = () => state;

export const getTotalCount = (s: CartState = state) =>
  STORE_KEYS.reduce((n, k) => n + (s.carts[k]?.totalQuantity ?? 0), 0);

export const openCart = () => setState({ open: true });
export const closeCart = () => setState({ open: false });
export const dismissNotice = () => setState({ notice: null });

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
function notify(notice: CartNotice) {
  setState({ notice });
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => setState({ notice: null }), 6000);
}

/* ------------------------------- persistence ------------------------------ */

const idKey = (s: StoreKey) => `shelfmate.storefrontCart.${s}`;
const PROCESSED_KEY = 'shelfmate.processedCartCalls';

const readId = (s: StoreKey) => {
  try {
    return localStorage.getItem(idKey(s));
  } catch {
    return null;
  }
};
const writeId = (s: StoreKey, id: string | null) => {
  try {
    if (id) localStorage.setItem(idKey(s), id);
    else localStorage.removeItem(idKey(s));
  } catch {
    /* storage unavailable: cart still works for this session */
  }
};

export function loadProcessedCalls(): Set<string> {
  try {
    const raw = localStorage.getItem(PROCESSED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}
export function saveProcessedCalls(ids: Set<string>) {
  try {
    localStorage.setItem(PROCESSED_KEY, JSON.stringify([...ids].slice(-200)));
  } catch {
    /* ignore */
  }
}

function commit(store: StoreKey, cart: StorefrontCart | null) {
  const carts = { ...state.carts };
  if (cart) carts[store] = cart;
  else delete carts[store];
  writeId(store, cart?.id ?? null);
  setState({ carts });
}

/* ------------------------------ serialization ----------------------------- */

// All Shopify cart operations run one at a time so rapid approvals can't race.
let chain: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

async function loadExisting(store: StoreKey): Promise<StorefrontCart | null> {
  const id = readId(store);
  if (!id) return null;
  const cart = await fetchCart(store, id);
  if (!cart) commit(store, null); // expired or completed: forget it
  return cart;
}

/* ------------------------------ public actions ---------------------------- */

/** Restores carts saved by a previous visit. Expired carts are dropped. */
export function hydrateCarts(): Promise<void> {
  return enqueue(async () => {
    await Promise.all(
      STORE_KEYS.filter((s) => isStorefrontConfigured(s) && readId(s)).map(async (s) => {
        try {
          const cart = await loadExisting(s);
          if (cart) commit(s, cart);
        } catch {
          /* offline: keep the stored ID, try again next visit */
        }
      }),
    );
  });
}

export interface AgentCartChange {
  store: StoreKey;
  /** "add" increases existing quantities; "set" replaces them. */
  mode: 'add' | 'set';
  items: LineInput[];
  removeVariantIds: string[];
}

async function applyOnce(change: AgentCartChange): Promise<StorefrontCart> {
  const { store, mode, items, removeVariantIds } = change;
  let cart = await loadExisting(store);

  if (!cart) {
    if (items.length === 0) throw new StorefrontError('user_error', 'Nothing to add to the cart.');
    cart = await cartCreate(store, items);
  } else {
    const byVariant = new Map(cart.lines.map((l) => [l.variantId, l]));
    const toAdd: LineInput[] = [];
    const toUpdate: { id: string; quantity: number }[] = [];
    for (const it of items) {
      const line = byVariant.get(it.variantId);
      if (!line) toAdd.push(it);
      else
        toUpdate.push({
          id: line.id,
          quantity: mode === 'add' ? line.quantity + it.quantity : it.quantity,
        });
    }
    const toRemove = removeVariantIds.flatMap((v) => {
      const line = byVariant.get(v);
      return line ? [line.id] : [];
    });

    if (toAdd.length) cart = await cartLinesAdd(store, cart.id, toAdd);
    if (toUpdate.length) cart = await cartLinesUpdate(store, cart.id, toUpdate);
    if (toRemove.length) cart = await cartLinesRemove(store, cart.id, toRemove);
  }

  // Confirm Shopify's cart really contains what was approved.
  const final = new Map(cart.lines.map((l) => [l.variantId, l.quantity]));
  for (const it of items) {
    const q = final.get(it.variantId) ?? 0;
    if (mode === 'set' ? q !== it.quantity : q < it.quantity) {
      console.error(
        `[Cart:${store}] Shopify cart does not match the approved change.`,
        { expected: it, actualQuantity: q, cartLines: cart.lines },
      );
      throw new StorefrontError('user_error', 'The store did not accept one of the items.');
    }
  }
  for (const v of removeVariantIds) {
    if (final.has(v)) {
      console.error(`[Cart:${store}] Variant was not removed.`, { variantId: v });
      throw new StorefrontError('user_error', 'The store did not remove an item.');
    }
  }
  return cart;
}

/**
 * Applies an APPROVED agent cart change to the store's Storefront cart and
 * updates React state only after Shopify confirms success. Resolves true on success.
 */
export function applyAgentCartChange(change: AgentCartChange): Promise<boolean> {
  const label = STORE_LABELS[change.store];
  return enqueue(async () => {
    if (!isStorefrontConfigured(change.store)) {
      notify({
        kind: 'error',
        text: `${label} cart sync is not configured (missing Storefront token).`,
      });
      return false;
    }
    setState({ busy: true });
    try {
      let cart: StorefrontCart;
      try {
        cart = await applyOnce(change);
      } catch (e) {
        if (!(e instanceof StorefrontError && e.code === 'expired')) throw e;
        commit(change.store, null); // cart expired mid-flight: start a fresh one
        cart = await applyOnce(change);
      }
      commit(change.store, cart);
      notify({ kind: 'success', text: `${label} cart updated (${cart.totalQuantity} items).` });
      return true;
    } catch (e) {
      console.error(`[Cart:${change.store}] Add to cart failed.`, {
        reason: e instanceof Error ? e.message : String(e),
        code: e instanceof StorefrontError ? e.code : undefined,
        change,
        error: e,
      });
      notify({
        kind: 'error',
        text: `Couldn't update your ${label} cart. ${e instanceof Error ? e.message : ''}`.trim(),
      });
      return false;
    } finally {
      setState({ busy: false });
    }
  });
}

/** Cart drawer edits (quantity 0 removes the line). */
export function setLineQuantity(store: StoreKey, lineId: string, quantity: number): Promise<void> {
  return enqueue(async () => {
    const cart = state.carts[store];
    if (!cart) return;
    setState({ busy: true });
    try {
      const next =
        quantity <= 0
          ? await cartLinesRemove(store, cart.id, [lineId])
          : await cartLinesUpdate(store, cart.id, [{ id: lineId, quantity }]);
      commit(store, next);
    } catch (e) {
      if (e instanceof StorefrontError && e.code === 'expired') commit(store, null);
      notify({
        kind: 'error',
        text: `Couldn't update your ${STORE_LABELS[store]} cart. ${e instanceof Error ? e.message : ''}`.trim(),
      });
    } finally {
      setState({ busy: false });
    }
  });
}
