export type AdminStore = 'urbanthread' | 'glowlab';

export type AdminProfile = {
  store: AdminStore;
  storeName: string;
  staffName: string;
};

export type AdminReport = {
  days: number;
  orderCount: number;
  orderValue: number;
  currency: string;
  unfulfilledCount: number;
  partial: boolean;
  message?: string;
};

export type AdminOrder = {
  id: string;
  name: string;
  createdAt: string;
  email: string | null;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: string;
  currency: string;
};

export type AdminCustomer = {
  id: string;
  name: string;
  email: string | null;
  state: string;
  ordersCount: number;
  totalSpent: string;
  createdAt: string;
};

async function readJson<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error('Admin API routes are not running. Start with npm run dev:vercel.');
  }
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? 'Request failed.');
  return body;
}

export async function adminMe() {
  return readJson<AdminProfile>(await fetch('/api/admin/me'));
}

export async function adminLogin(store: AdminStore, password: string) {
  return readJson<{ ok: boolean }>(
    await fetch('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store, password }),
    }),
  );
}

export async function adminLogout() {
  return readJson<{ ok: boolean }>(
    await fetch('/api/admin/auth/logout', {
      method: 'POST',
    }),
  );
}

export async function adminReport(days: 7 | 30 | 60) {
  return readJson<AdminReport>(await fetch(`/api/admin/report?days=${days}`));
}

export async function adminOrders(limit = 50) {
  return readJson<{ orders: AdminOrder[] }>(await fetch(`/api/admin/orders?limit=${limit}`));
}

export async function adminCustomers(limit = 50) {
  return readJson<{ customers: AdminCustomer[] }>(await fetch(`/api/admin/customers?limit=${limit}`));
}

// ---------------------------------------------------------------------------
// GraphQL-backed, read-only dashboard data (new admin UI).
// Authenticated via the admin headers already set by AdminSessionContext
// (x-shelfmate-admin-store / x-shelfmate-admin-password), same mechanism the
// chat admin tools use — no cookie session required.
// ---------------------------------------------------------------------------

export type AdminShopDetails = {
  name: string;
  email: string | null;
  contactEmail: string | null;
  myshopifyDomain: string;
  primaryDomain: { url: string; host: string };
  currencyCode: string;
  ianaTimezone: string;
  plan: { displayName: string };
};

export type AdminPageInfo = {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  endCursor: string | null;
  startCursor: string | null;
};

export type AdminProductListItem = {
  id: string;
  title: string;
  handle: string;
  status: string;
  vendor: string;
  productType: string;
  totalInventory: number;
  featuredImage: { url: string; altText: string | null } | null;
  priceRangeV2: {
    minVariantPrice: { amount: string; currencyCode: string };
    maxVariantPrice: { amount: string; currencyCode: string };
  };
};

export type AdminInventoryLevel = {
  available: number | null;
  location: { id: string; name: string };
};

export type AdminProductVariant = {
  id: string;
  title: string;
  sku: string | null;
  price: string;
  compareAtPrice: string | null;
  availableForSale: boolean;
  inventoryItemId: string;
  inventoryLevels: AdminInventoryLevel[];
};

export type AdminProductDetail = {
  id: string;
  title: string;
  handle: string;
  status: string;
  vendor: string;
  productType: string;
  descriptionHtml: string;
  totalInventory: number;
  images: { url: string; altText: string | null }[];
  variants: AdminProductVariant[];
};

export type AdminOrderListItem = {
  id: string;
  name: string;
  createdAt: string;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  email: string | null;
  customer: { displayName: string; email: string | null } | null;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
};

export type AdminOrderDetail = AdminOrderListItem & {
  phone: string | null;
  note: string | null;
  shippingAddress: {
    address1: string | null;
    address2: string | null;
    city: string | null;
    provinceCode: string | null;
    countryCodeV2: string | null;
    zip: string | null;
  } | null;
  subtotalPriceSet: { shopMoney: { amount: string; currencyCode: string } } | null;
  totalShippingPriceSet: { shopMoney: { amount: string; currencyCode: string } } | null;
  totalTaxSet: { shopMoney: { amount: string; currencyCode: string } } | null;
  lineItems: {
    title: string;
    quantity: number;
    sku: string | null;
    variant: { id: string; title: string } | null;
    originalUnitPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  }[];
};

function adminHeaders(): Record<string, string> {
  try {
    const enabled = localStorage.getItem('shelfmate.admin.enabled') === '1';
    const store = localStorage.getItem('shelfmate.admin.store');
    const password = localStorage.getItem('shelfmate.admin.password');
    if (enabled && (store === 'urbanthread' || store === 'glowlab') && password) {
      return { 'x-shelfmate-admin-store': store, 'x-shelfmate-admin-password': password };
    }
  } catch {
    // ignore
  }
  return {};
}

export async function adminShopDetails() {
  return readJson<{ shop: AdminShopDetails }>(
    await fetch('/api/admin/shop', { headers: adminHeaders() }),
  );
}

export async function adminProducts(options: { query?: string; after?: string | null; limit?: number } = {}) {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.after) params.set('after', options.after);
  params.set('limit', String(options.limit ?? 20));
  return readJson<{ items: AdminProductListItem[]; pageInfo: AdminPageInfo }>(
    await fetch(`/api/admin/products?${params.toString()}`, { headers: adminHeaders() }),
  );
}

export async function adminProductDetail(id: string) {
  return readJson<{ product: AdminProductDetail }>(
    await fetch(`/api/admin/product?id=${encodeURIComponent(id)}`, { headers: adminHeaders() }),
  );
}

export async function adminInventoryLevels(inventoryItemId: string) {
  return readJson<{ levels: AdminInventoryLevel[] }>(
    await fetch(`/api/admin/inventory?inventoryItemId=${encodeURIComponent(inventoryItemId)}`, {
      headers: adminHeaders(),
    }),
  );
}

export async function adminOrdersList(options: { query?: string; after?: string | null; limit?: number } = {}) {
  const params = new URLSearchParams();
  if (options.query) params.set('query', options.query);
  if (options.after) params.set('after', options.after);
  params.set('limit', String(options.limit ?? 20));
  return readJson<{ items: AdminOrderListItem[]; pageInfo: AdminPageInfo }>(
    await fetch(`/api/admin/ordersList?${params.toString()}`, { headers: adminHeaders() }),
  );
}

export async function adminOrderDetail(id: string) {
  return readJson<{ order: AdminOrderDetail }>(
    await fetch(`/api/admin/order?id=${encodeURIComponent(id)}`, { headers: adminHeaders() }),
  );
}
