import {
  getStorefrontEndpoint,
  getStorefrontToken,
  STORE_LABELS,
  type StoreKey,
} from './storefrontConfig';

export type StorefrontErrorCode =
  | 'config'
  | 'network'
  | 'graphql'
  | 'user_error'
  | 'expired';

export class StorefrontError extends Error {
  readonly code: StorefrontErrorCode;
  constructor(code: StorefrontErrorCode, message: string) {
    super(message);
    this.name = 'StorefrontError';
    this.code = code;
  }
}

/** Logs the reason and details, then returns the error so callers can `throw fail(...)`. */
function fail(
  store: StoreKey,
  operation: string,
  code: StorefrontErrorCode,
  reason: string,
  details?: unknown,
): StorefrontError {
  console.error(
    `[Storefront:${store}] ${operation} failed (${code}): ${reason}`,
    details ?? '',
  );
  return new StorefrontError(code, reason);
}

export interface Money {
  amount: number;
  currencyCode: string;
  formatted: string;
}

export interface StorefrontCartLine {
  id: string;
  variantId: string;
  quantity: number;
  title: string;
  variantTitle?: string;
  imageUrl?: string;
  total: Money;
}

export interface StorefrontCart {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  subtotal: Money;
  lines: StorefrontCartLine[];
}

export interface LineInput {
  variantId: string;
  quantity: number;
}

/* --------------------------------- GraphQL -------------------------------- */

const CART_FIELDS = `
  fragment CartFields on Cart {
    id
    checkoutUrl
    totalQuantity
    cost { subtotalAmount { amount currencyCode } }
    lines(first: 100) {
      nodes {
        id
        quantity
        cost { totalAmount { amount currencyCode } }
        merchandise {
          ... on ProductVariant {
            id
            title
            image { url }
            product { title }
          }
        }
      }
    }
  }
`;

const USER_ERRORS = `userErrors { field message code }`;

const Q_CART = `query Cart($id: ID!) { cart(id: $id) { ...CartFields } } ${CART_FIELDS}`;
const M_CREATE = `mutation CartCreate($lines: [CartLineInput!]) {
  cartCreate(input: { lines: $lines }) { cart { ...CartFields } ${USER_ERRORS} }
} ${CART_FIELDS}`;
const M_ADD = `mutation CartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!) {
  cartLinesAdd(cartId: $cartId, lines: $lines) { cart { ...CartFields } ${USER_ERRORS} }
} ${CART_FIELDS}`;
const M_UPDATE = `mutation CartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!) {
  cartLinesUpdate(cartId: $cartId, lines: $lines) { cart { ...CartFields } ${USER_ERRORS} }
} ${CART_FIELDS}`;
const M_REMOVE = `mutation CartLinesRemove($cartId: ID!, $lineIds: [ID!]!) {
  cartLinesRemove(cartId: $cartId, lineIds: $lineIds) { cart { ...CartFields } ${USER_ERRORS} }
} ${CART_FIELDS}`;

interface RawMoney {
  amount: string;
  currencyCode: string;
}
interface RawCart {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  cost: { subtotalAmount: RawMoney };
  lines: {
    nodes: {
      id: string;
      quantity: number;
      cost: { totalAmount: RawMoney };
      merchandise: {
        id?: string;
        title?: string;
        image?: { url: string } | null;
        product?: { title: string };
      } | null;
    }[];
  };
}
interface UserError {
  field?: string[] | null;
  message: string;
  code?: string | null;
}

const operationName = (query: string) =>
  /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? 'request';

async function gql<T>(
  store: StoreKey,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const token = getStorefrontToken(store); // optional: tokenless when unset
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (token) headers['X-Shopify-Storefront-Access-Token'] = token;

  let res: Response;
  try {
    res = await fetch(getStorefrontEndpoint(store), {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables }),
    });
  } catch (err) {
    throw fail(
      store,
      operationName(query),
      'network',
      'Could not reach the store. Check your connection.',
      err,
    );
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw fail(
      store,
      operationName(query),
      'graphql',
      `${STORE_LABELS[store]} Storefront API returned HTTP ${res.status}.`,
      body.slice(0, 500),
    );
  }

  const json = (await res.json()) as {
    data?: T;
    errors?: { message: string }[];
  };
  if (json.errors?.length || !json.data) {
    throw fail(
      store,
      operationName(query),
      'graphql',
      json.errors?.map((e) => e.message).join('; ') || 'Empty Storefront API response.',
      { errors: json.errors, variables },
    );
  }
  return json.data;
}

/* --------------------------------- mapping -------------------------------- */

function money(m: RawMoney): Money {
  const amount = Number(m.amount);
  let formatted = `${m.amount} ${m.currencyCode}`;
  try {
    formatted = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: m.currencyCode,
    }).format(amount);
  } catch {
    /* unknown currency code: keep fallback */
  }
  return { amount, currencyCode: m.currencyCode, formatted };
}

function mapCart(raw: RawCart): StorefrontCart {
  return {
    id: raw.id,
    checkoutUrl: raw.checkoutUrl,
    totalQuantity: raw.totalQuantity,
    subtotal: money(raw.cost.subtotalAmount),
    lines: raw.lines.nodes.flatMap((l) =>
      l.merchandise?.id
        ? [
            {
              id: l.id,
              variantId: l.merchandise.id,
              quantity: l.quantity,
              title: l.merchandise.product?.title ?? l.merchandise.title ?? 'Item',
              variantTitle:
                l.merchandise.title && l.merchandise.title !== 'Default Title'
                  ? l.merchandise.title
                  : undefined,
              imageUrl: l.merchandise.image?.url,
              total: money(l.cost.totalAmount),
            },
          ]
        : [],
    ),
  };
}

/** Runs a cart mutation; success means Shopify returned a cart with no userErrors. */
async function mutate(
  store: StoreKey,
  query: string,
  field: string,
  variables: Record<string, unknown>,
): Promise<StorefrontCart> {
  const data = await gql<Record<string, { cart: RawCart | null; userErrors: UserError[] }>>(
    store,
    query,
    variables,
  );
  const result = data[field];
  if (result?.userErrors?.length) {
    const msg = result.userErrors.map((e) => e.message).join('; ');
    // Expired/unknown cart IDs come back as an INVALID error on the cart
    const expired =
      /cart.*(not exist|not found|invalid)|invalid.*cart/i.test(msg) && !result.cart;
    throw fail(store, field, expired ? 'expired' : 'user_error', msg, {
      userErrors: result.userErrors,
      variables,
    });
  }
  if (!result?.cart) {
    throw fail(store, field, 'expired', 'The cart no longer exists.', { variables });
  }
  return mapCart(result.cart);
}

/* ------------------------------- operations ------------------------------- */

/** Returns null when the cart is expired, completed or unknown. */
export async function fetchCart(store: StoreKey, cartId: string): Promise<StorefrontCart | null> {
  const data = await gql<{ cart: RawCart | null }>(store, Q_CART, { id: cartId });
  return data.cart ? mapCart(data.cart) : null;
}

export function cartCreate(store: StoreKey, lines: LineInput[]) {
  return mutate(store, M_CREATE, 'cartCreate', {
    lines: lines.map((l) => ({ merchandiseId: l.variantId, quantity: l.quantity })),
  });
}

export function cartLinesAdd(store: StoreKey, cartId: string, lines: LineInput[]) {
  return mutate(store, M_ADD, 'cartLinesAdd', {
    cartId,
    lines: lines.map((l) => ({ merchandiseId: l.variantId, quantity: l.quantity })),
  });
}

export function cartLinesUpdate(
  store: StoreKey,
  cartId: string,
  lines: { id: string; quantity: number }[],
) {
  return mutate(store, M_UPDATE, 'cartLinesUpdate', { cartId, lines });
}

export function cartLinesRemove(store: StoreKey, cartId: string, lineIds: string[]) {
  return mutate(store, M_REMOVE, 'cartLinesRemove', { cartId, lineIds });
}
