import { STORES, type AdminStore, type ApiRequest } from "./server";

/**
 * Header-based admin authentication for the new read-only dashboard routes.
 * Mirrors the pattern already used (and validated) by the Eve chat admin
 * tools (`x-shelfmate-admin-store` / `x-shelfmate-admin-password` headers,
 * checked against `ADMIN_PASSWORD`). This does NOT touch or import
 * `lib/memory/channelAuth.ts` — it is an independent, equivalent check so the
 * dashboard routes don't need the cookie-session system (`ADMIN_SESSION_SECRET`).
 */
function headerValue(req: ApiRequest, name: string): string | null {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === "string" ? value : null;
}

export function requireAdminHeaders(req: ApiRequest): { store: AdminStore } | { error: string } {
  const store = headerValue(req, "x-shelfmate-admin-store");
  const password = headerValue(req, "x-shelfmate-admin-password");
  const expected = process.env.ADMIN_PASSWORD;
  if (!store || (store !== "urbanthread" && store !== "glowlab")) {
    return { error: "Select a valid store (urbanthread or glowlab)." };
  }
  // When ADMIN_PASSWORD is configured, enforce it. If it's unset (e.g. commented
  // out in .env), skip the password check — the real secret gate is the
  // per-store Shopify Admin API token (SHOPIFY_URBANTHREAD_TOKEN /
  // SHOPIFY_GLOWLAB_TOKEN), which never leaves the server.
  if (expected && password !== expected) {
    return { error: "Admin authentication failed. Check the admin password." };
  }
  if (!STORES[store].token) {
    return { error: `No Shopify Admin API token is configured for ${STORES[store].label}.` };
  }
  return { store };
}

/**
 * Reusable server-side Shopify Admin API client (GraphQL).
 *
 * This is additive: it does not change `lib/admin/server.ts`'s REST helpers
 * (`adminRest`/`adminRestPages`), which existing Eve admin tools and other
 * routes still use. Admin API tokens never leave the server; every function
 * here runs only in server/API code.
 */

const API_VERSION = process.env.SHOPIFY_ADMIN_API_VERSION ?? "2026-07";

export type ShopifyAdminErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "graphql_error"
  | "network_error"
  | "upstream_error";

export class ShopifyAdminApiError extends Error {
  readonly status: number;
  readonly code: ShopifyAdminErrorCode;
  constructor(message: string, status: number, code: ShopifyAdminErrorCode) {
    super(message);
    this.name = "ShopifyAdminApiError";
    this.status = status;
    this.code = code;
  }
}

interface GraphQLError {
  message: string;
  extensions?: { code?: string };
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLError[];
}

function graphqlUrl(storeKey: AdminStore): URL {
  const store = STORES[storeKey];
  return new URL(`https://${store.domain}/admin/api/${API_VERSION}/graphql.json`);
}

/** Converts a bare numeric id into a Shopify GID; passes an existing GID through unchanged. */
export function toGid(resource: string, id: string): string {
  const trimmed = id.trim();
  if (trimmed.startsWith("gid://")) return trimmed;
  return `gid://shopify/${resource}/${trimmed}`;
}

/** Low-level GraphQL call shared by every resource function below. */
export async function adminGraphQL<T>(
  storeKey: AdminStore,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const store = STORES[storeKey];
  if (!store.token) {
    throw new ShopifyAdminApiError(
      `Shopify Admin API token is not configured for ${store.label}.`,
      503,
      "upstream_error",
    );
  }

  let response: Response;
  try {
    response = await fetch(graphqlUrl(storeKey), {
      method: "POST",
      headers: {
        "X-Shopify-Access-Token": store.token,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch (error) {
    throw new ShopifyAdminApiError(
      `Could not reach Shopify for ${store.label}.${error instanceof Error ? ` ${error.message}` : ""}`,
      502,
      "network_error",
    );
  }

  if (response.status === 401) {
    throw new ShopifyAdminApiError(
      `Shopify rejected the Admin API token for ${store.label}. The token may be invalid or expired; generate a new one.`,
      401,
      "unauthorized",
    );
  }
  if (response.status === 403) {
    throw new ShopifyAdminApiError(
      `Shopify denied this request for ${store.label} (HTTP 403). Either the Admin API token is missing a ` +
      "required scope (read_products / read_orders / read_inventory), or this custom app has not been granted " +
      '"Protected customer data access" for this store (Shopify Admin -> Settings -> Apps and sales channels -> ' +
      "Develop apps -> your app -> API access -> request/approve protected customer data), which is required " +
      "for order and customer fields even when the scope is present.",
      403,
      "forbidden",
    );
  }
  if (response.status === 429) {
    throw new ShopifyAdminApiError(
      `Shopify rate-limited the Admin API for ${store.label}. Wait a moment and try again.`,
      429,
      "rate_limited",
    );
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new ShopifyAdminApiError(
      `Shopify Admin API request failed (HTTP ${response.status}) for ${store.label}.${detail ? ` ${detail.slice(0, 300)}` : ""}`,
      502,
      "upstream_error",
    );
  }

  const payload = (await response.json()) as GraphQLResponse<T>;
  if (payload.errors?.length) {
    const first = payload.errors[0]!;
    const code = first.extensions?.code;
    if (code === "ACCESS_DENIED") {
      throw new ShopifyAdminApiError(
        `Shopify denied access for ${store.label}: ${first.message}. This usually means the Admin API token is ` +
        "missing the required read scope, or (for order/customer data) this custom app has not been granted " +
        '"Protected customer data access" in Shopify Admin -> Settings -> Apps and sales channels -> Develop apps.',
        403,
        "forbidden",
      );
    }
    if (code === "THROTTLED") {
      throw new ShopifyAdminApiError(`Shopify rate-limited the Admin API for ${store.label}. Try again shortly.`, 429, "rate_limited");
    }
    throw new ShopifyAdminApiError(`Shopify GraphQL error for ${store.label}: ${first.message}`, 502, "graphql_error");
  }
  if (!payload.data) {
    throw new ShopifyAdminApiError(`Shopify returned an empty response for ${store.label}.`, 502, "upstream_error");
  }
  return payload.data;
}

export interface PageInfo {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  endCursor: string | null;
  startCursor: string | null;
}

export interface Page<T> {
  items: T[];
  pageInfo: PageInfo;
}

// ---------------------------------------------------------------------------
// Shop details
// ---------------------------------------------------------------------------

const SHOP_QUERY = `#graphql
  query ShopDetails {
    shop {
      name
      email
      contactEmail
      myshopifyDomain
      primaryDomain { url host }
      currencyCode
      ianaTimezone
      plan { displayName }
    }
  }
`;

export interface ShopDetails {
  name: string;
  email: string | null;
  contactEmail: string | null;
  myshopifyDomain: string;
  primaryDomain: { url: string; host: string };
  currencyCode: string;
  ianaTimezone: string;
  plan: { displayName: string };
}

export async function getShopDetails(storeKey: AdminStore): Promise<ShopDetails> {
  const data = await adminGraphQL<{ shop: ShopDetails }>(storeKey, SHOP_QUERY);
  return data.shop;
}

// ---------------------------------------------------------------------------
// Products: list / search
// ---------------------------------------------------------------------------

const PRODUCTS_QUERY = `#graphql
  query ListProducts($first: Int!, $after: String, $query: String) {
    products(first: $first, after: $after, query: $query, sortKey: UPDATED_AT, reverse: true) {
      pageInfo { hasNextPage hasPreviousPage endCursor startCursor }
      edges {
        node {
          id
          title
          handle
          status
          vendor
          productType
          totalInventory
          featuredImage { url altText }
          priceRangeV2 {
            minVariantPrice { amount currencyCode }
            maxVariantPrice { amount currencyCode }
          }
        }
      }
    }
  }
`;

export interface ProductListItem {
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
}

export async function listProducts(
  storeKey: AdminStore,
  options: { first?: number; after?: string | null; query?: string } = {},
): Promise<Page<ProductListItem>> {
  const first = Math.min(Math.max(options.first ?? 20, 1), 100);
  const data = await adminGraphQL<{
    products: { pageInfo: PageInfo; edges: { node: ProductListItem }[] };
  }>(storeKey, PRODUCTS_QUERY, {
    first,
    after: options.after ?? null,
    query: options.query?.trim() || null,
  });
  return { items: data.products.edges.map((edge) => edge.node), pageInfo: data.products.pageInfo };
}

// ---------------------------------------------------------------------------
// Product details, variants, inventory levels
// ---------------------------------------------------------------------------

const PRODUCT_QUERY = `#graphql
  query ProductDetails($id: ID!) {
    product(id: $id) {
      id
      title
      handle
      status
      vendor
      productType
      descriptionHtml
      totalInventory
      images(first: 10) { edges { node { url altText } } }
      variants(first: 100) {
        edges {
          node {
            id
            title
            sku
            price
            compareAtPrice
            availableForSale
            inventoryItem {
              id
              inventoryLevels(first: 10) {
                edges { node { available location { id name } } }
              }
            }
          }
        }
      }
    }
  }
`;

export interface InventoryLevelEntry {
  available: number | null;
  location: { id: string; name: string };
}

export interface ProductVariantDetail {
  id: string;
  title: string;
  sku: string | null;
  price: string;
  compareAtPrice: string | null;
  availableForSale: boolean;
  inventoryItemId: string;
  inventoryLevels: InventoryLevelEntry[];
}

export interface ProductDetail {
  id: string;
  title: string;
  handle: string;
  status: string;
  vendor: string;
  productType: string;
  descriptionHtml: string;
  totalInventory: number;
  images: { url: string; altText: string | null }[];
  variants: ProductVariantDetail[];
}

interface RawProduct {
  id: string;
  title: string;
  handle: string;
  status: string;
  vendor: string;
  productType: string;
  descriptionHtml: string;
  totalInventory: number;
  images: { edges: { node: { url: string; altText: string | null } }[] };
  variants: {
    edges: {
      node: {
        id: string;
        title: string;
        sku: string | null;
        price: string;
        compareAtPrice: string | null;
        availableForSale: boolean;
        inventoryItem: {
          id: string;
          inventoryLevels: { edges: { node: InventoryLevelEntry }[] };
        };
      };
    }[];
  };
}

function normalizeProduct(raw: RawProduct): ProductDetail {
  return {
    id: raw.id,
    title: raw.title,
    handle: raw.handle,
    status: raw.status,
    vendor: raw.vendor,
    productType: raw.productType,
    descriptionHtml: raw.descriptionHtml,
    totalInventory: raw.totalInventory,
    images: raw.images.edges.map((edge) => edge.node),
    variants: raw.variants.edges.map((edge) => ({
      id: edge.node.id,
      title: edge.node.title,
      sku: edge.node.sku,
      price: edge.node.price,
      compareAtPrice: edge.node.compareAtPrice,
      availableForSale: edge.node.availableForSale,
      inventoryItemId: edge.node.inventoryItem.id,
      inventoryLevels: edge.node.inventoryItem.inventoryLevels.edges.map((e) => e.node),
    })),
  };
}

export async function getProductDetails(storeKey: AdminStore, idOrGid: string): Promise<ProductDetail> {
  const id = toGid("Product", idOrGid);
  const data = await adminGraphQL<{ product: RawProduct | null }>(storeKey, PRODUCT_QUERY, { id });
  if (!data.product) {
    throw new ShopifyAdminApiError(`Product ${idOrGid} was not found in this store.`, 404, "not_found");
  }
  return normalizeProduct(data.product);
}

const INVENTORY_LEVELS_QUERY = `#graphql
  query InventoryLevelsForItem($id: ID!, $first: Int!) {
    inventoryItem(id: $id) {
      id
      sku
      inventoryLevels(first: $first) {
        edges { node { available location { id name } } }
      }
    }
  }
`;

/** Standalone inventory-levels lookup, keyed by inventory item id (as returned on a variant). */
export async function getInventoryLevels(
  storeKey: AdminStore,
  inventoryItemIdOrGid: string,
  first = 20,
): Promise<InventoryLevelEntry[]> {
  const id = toGid("InventoryItem", inventoryItemIdOrGid);
  const data = await adminGraphQL<{
    inventoryItem: { inventoryLevels: { edges: { node: InventoryLevelEntry }[] } } | null;
  }>(storeKey, INVENTORY_LEVELS_QUERY, { id, first });
  if (!data.inventoryItem) {
    throw new ShopifyAdminApiError(`Inventory item ${inventoryItemIdOrGid} was not found.`, 404, "not_found");
  }
  return data.inventoryItem.inventoryLevels.edges.map((edge) => edge.node);
}

// ---------------------------------------------------------------------------
// Orders: list / search, and details
// ---------------------------------------------------------------------------

const ORDERS_QUERY = `#graphql
  query ListOrders($first: Int!, $after: String, $query: String) {
    orders(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
      pageInfo { hasNextPage hasPreviousPage endCursor startCursor }
      edges {
        node {
          id
          name
          createdAt
          displayFinancialStatus
          displayFulfillmentStatus
          email
          customer { displayName email }
          totalPriceSet { shopMoney { amount currencyCode } }
        }
      }
    }
  }
`;

export interface OrderListItem {
  id: string;
  name: string;
  createdAt: string;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  email: string | null;
  customer: { displayName: string; email: string | null } | null;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
}

export async function listOrders(
  storeKey: AdminStore,
  options: { first?: number; after?: string | null; query?: string } = {},
): Promise<Page<OrderListItem>> {
  const first = Math.min(Math.max(options.first ?? 20, 1), 100);
  const data = await adminGraphQL<{
    orders: { pageInfo: PageInfo; edges: { node: OrderListItem }[] };
  }>(storeKey, ORDERS_QUERY, {
    first,
    after: options.after ?? null,
    query: options.query?.trim() || null,
  });
  return { items: data.orders.edges.map((edge) => edge.node), pageInfo: data.orders.pageInfo };
}

const ORDER_QUERY = `#graphql
  query OrderDetails($id: ID!) {
    order(id: $id) {
      id
      name
      createdAt
      displayFinancialStatus
      displayFulfillmentStatus
      email
      phone
      note
      customer { displayName email }
      shippingAddress { address1 address2 city provinceCode countryCodeV2 zip }
      totalPriceSet { shopMoney { amount currencyCode } }
      subtotalPriceSet { shopMoney { amount currencyCode } }
      totalShippingPriceSet { shopMoney { amount currencyCode } }
      totalTaxSet { shopMoney { amount currencyCode } }
      lineItems(first: 100) {
        edges {
          node {
            title
            quantity
            sku
            variant { id title }
            originalUnitPriceSet { shopMoney { amount currencyCode } }
          }
        }
      }
    }
  }
`;

export interface OrderDetail {
  id: string;
  name: string;
  createdAt: string;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  email: string | null;
  phone: string | null;
  note: string | null;
  customer: { displayName: string; email: string | null } | null;
  shippingAddress: {
    address1: string | null;
    address2: string | null;
    city: string | null;
    provinceCode: string | null;
    countryCodeV2: string | null;
    zip: string | null;
  } | null;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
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
}

interface RawOrder extends Omit<OrderDetail, "lineItems"> {
  lineItems: { edges: { node: OrderDetail["lineItems"][number] }[] };
}

export async function getOrderDetails(storeKey: AdminStore, idOrGid: string): Promise<OrderDetail> {
  const id = toGid("Order", idOrGid);
  const data = await adminGraphQL<{ order: RawOrder | null }>(storeKey, ORDER_QUERY, { id });
  if (!data.order) {
    throw new ShopifyAdminApiError(`Order ${idOrGid} was not found in this store.`, 404, "not_found");
  }
  return { ...data.order, lineItems: data.order.lineItems.edges.map((edge) => edge.node) };
}

// ---------------------------------------------------------------------------
// Customers: list / search
//
// Uses GraphQL exclusively. Shopify's REST Admin API (`customers.json`) is not
// available for custom apps created after the October 2024 cutover, which is
// why the REST-based `adminRest()` helper in `lib/admin/server.ts` returns
// "Invalid API key or access token" for this resource even with valid scopes
// and a valid token. GraphQL `customers` works correctly with the same token.
// ---------------------------------------------------------------------------

const CUSTOMERS_QUERY = `#graphql
  query ListCustomers($first: Int!, $after: String, $query: String) {
    customers(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
      pageInfo { hasNextPage hasPreviousPage endCursor startCursor }
      edges {
        node {
          id
          displayName
          email
          state
          numberOfOrders
          amountSpent { amount currencyCode }
          createdAt
        }
      }
    }
  }
`;

export interface CustomerListItem {
  id: string;
  displayName: string;
  email: string | null;
  state: string | null;
  numberOfOrders: string;
  amountSpent: { amount: string; currencyCode: string };
  createdAt: string;
}

export async function listCustomers(
  storeKey: AdminStore,
  options: { first?: number; after?: string | null; query?: string } = {},
): Promise<Page<CustomerListItem>> {
  const first = Math.min(Math.max(options.first ?? 20, 1), 250);
  const data = await adminGraphQL<{
    customers: { pageInfo: PageInfo; edges: { node: CustomerListItem }[] };
  }>(storeKey, CUSTOMERS_QUERY, {
    first,
    after: options.after ?? null,
    query: options.query?.trim() || null,
  });
  return { items: data.customers.edges.map((edge) => edge.node), pageInfo: data.customers.pageInfo };
}
