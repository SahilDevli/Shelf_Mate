import { useCallback, useEffect, useState } from 'react';
import styles from './AdminDashboard.module.scss';
import { useAdminSession } from '../../context/AdminSessionContext';
import {
  adminShopDetails,
  adminProducts,
  adminProductDetail,
  adminOrdersList,
  adminOrderDetail,
  type AdminShopDetails,
  type AdminProductListItem,
  type AdminProductDetail,
  type AdminOrderListItem,
  type AdminOrderDetail,
  type AdminPageInfo,
} from '../../services/admin/adminApi';

type Tab = 'products' | 'orders';

function money(amount: string, currencyCode: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currencyCode }).format(Number(amount));
  } catch {
    return `${amount} ${currencyCode}`;
  }
}

export default function AdminDashboard() {
  const admin = useAdminSession();
  const storeName = admin.profile?.storeName ?? '';

  const [tab, setTab] = useState<Tab>('products');

  const [shop, setShop] = useState<AdminShopDetails | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);

  const [productQuery, setProductQuery] = useState('');
  const [products, setProducts] = useState<AdminProductListItem[]>([]);
  const [productPageInfo, setProductPageInfo] = useState<AdminPageInfo | null>(null);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<AdminProductDetail | null>(null);
  const [productDetailError, setProductDetailError] = useState<string | null>(null);

  const [orderQuery, setOrderQuery] = useState('');
  const [orders, setOrders] = useState<AdminOrderListItem[]>([]);
  const [orderPageInfo, setOrderPageInfo] = useState<AdminPageInfo | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderDetail | null>(null);
  const [orderDetailError, setOrderDetailError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    adminShopDetails()
      .then(({ shop }) => {
        if (!cancelled) setShop(shop);
      })
      .catch((e: unknown) => {
        if (!cancelled) setShopError(e instanceof Error ? e.message : 'Shop details could not be loaded.');
      });
    return () => {
      cancelled = true;
    };
    // Re-fetch whenever the selected store changes.
  }, [admin.profile?.store]);

  const loadProducts = useCallback(
    async (after?: string | null) => {
      setProductsLoading(true);
      setProductsError(null);
      try {
        const page = await adminProducts({ query: productQuery, after, limit: 20 });
        setProducts((prev) => (after ? [...prev, ...page.items] : page.items));
        setProductPageInfo(page.pageInfo);
      } catch (e) {
        setProductsError(e instanceof Error ? e.message : 'Products could not be loaded.');
      } finally {
        setProductsLoading(false);
      }
    },
    [productQuery],
  );

  const loadOrders = useCallback(
    async (after?: string | null) => {
      setOrdersLoading(true);
      setOrdersError(null);
      try {
        const page = await adminOrdersList({ query: orderQuery, after, limit: 20 });
        setOrders((prev) => (after ? [...prev, ...page.items] : page.items));
        setOrderPageInfo(page.pageInfo);
      } catch (e) {
        setOrdersError(e instanceof Error ? e.message : 'Orders could not be loaded.');
      } finally {
        setOrdersLoading(false);
      }
    },
    [orderQuery],
  );

  useEffect(() => {
    if (tab === 'products') void loadProducts();
    if (tab === 'orders') void loadOrders();
    // Reset detail panels on store/tab change.
    setSelectedProduct(null);
    setSelectedOrder(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, admin.profile?.store]);

  const openProduct = async (id: string) => {
    setProductDetailError(null);
    setSelectedProduct(null);
    try {
      const { product } = await adminProductDetail(id);
      setSelectedProduct(product);
    } catch (e) {
      setProductDetailError(e instanceof Error ? e.message : 'Product details could not be loaded.');
    }
  };

  const openOrder = async (id: string) => {
    setOrderDetailError(null);
    setSelectedOrder(null);
    try {
      const { order } = await adminOrderDetail(id);
      setSelectedOrder(order);
    } catch (e) {
      setOrderDetailError(e instanceof Error ? e.message : 'Order details could not be loaded.');
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.content}>
        <p className={styles.eyebrow}>Admin · {storeName}</p>
        <div className={styles.headingRow}>
          <h1>Store dashboard</h1>
          <div className={styles.range}>
            <label htmlFor="admin-tab">View</label>
            <select id="admin-tab" value={tab} onChange={(e) => setTab(e.target.value as Tab)}>
              <option value="products">Products &amp; inventory</option>
              <option value="orders">Orders</option>
            </select>
          </div>
        </div>

        {shopError && <p className={styles.error}>{shopError}</p>}
        {shop && (
          <div className={styles.metrics}>
            <div className={styles.metric}>
              <span>Shop</span>
              <strong>{shop.name}</strong>
              <small>{shop.myshopifyDomain}</small>
            </div>
            <div className={styles.metric}>
              <span>Currency</span>
              <strong>{shop.currencyCode}</strong>
              <small>{shop.ianaTimezone}</small>
            </div>
            <div className={styles.metric}>
              <span>Plan</span>
              <strong>{shop.plan.displayName}</strong>
              <small>{shop.contactEmail ?? shop.email ?? '—'}</small>
            </div>
          </div>
        )}

        {tab === 'products' && (
          <div className={styles.panel}>
            <div className={styles.panelHead}>
              <h2>Products</h2>
              <p className={styles.muted}>Read-only list from Shopify. Search by title, vendor, or status.</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadProducts();
                }}
                style={{ display: 'flex', gap: 8, marginTop: 10 }}
              >
                <input
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="e.g. title:shirt or status:active"
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid #d9dee7' }}
                />
                <button type="submit" disabled={productsLoading}>Search</button>
              </form>
            </div>
            {productsError && <p className={styles.error}>{productsError}</p>}
            <div className={styles.results}>
              <ul>
                {products.map((p) => (
                  <li key={p.id}>
                    <strong>
                      <button
                        type="button"
                        onClick={() => void openProduct(p.id)}
                        style={{ background: 'none', border: 'none', padding: 0, color: '#1a56db', cursor: 'pointer', font: 'inherit' }}
                      >
                        {p.title}
                      </button>
                    </strong>
                    <small>
                      {p.vendor} · {p.status} · inventory {p.totalInventory} ·{' '}
                      {money(p.priceRangeV2.minVariantPrice.amount, p.priceRangeV2.minVariantPrice.currencyCode)}
                      {p.priceRangeV2.minVariantPrice.amount !== p.priceRangeV2.maxVariantPrice.amount &&
                        ` – ${money(p.priceRangeV2.maxVariantPrice.amount, p.priceRangeV2.maxVariantPrice.currencyCode)}`}
                    </small>
                  </li>
                ))}
              </ul>
              {!productsLoading && products.length === 0 && !productsError && (
                <p className={styles.muted}>No products found.</p>
              )}
            </div>
            {productPageInfo?.hasNextPage && (
              <button type="button" disabled={productsLoading} onClick={() => void loadProducts(productPageInfo.endCursor)}>
                {productsLoading ? 'Loading…' : 'Load more'}
              </button>
            )}

            {productDetailError && <p className={styles.error}>{productDetailError}</p>}
            {selectedProduct && (
              <div className={styles.panel} style={{ marginTop: 16 }}>
                <div className={styles.panelHead}>
                  <h2>{selectedProduct.title}</h2>
                  <p className={styles.muted}>
                    {selectedProduct.productType} · {selectedProduct.status} · total inventory {selectedProduct.totalInventory}
                  </p>
                </div>
                <div className={styles.results}>
                  <ul>
                    {selectedProduct.variants.map((v) => (
                      <li key={v.id}>
                        <strong>
                          {v.title} {v.sku ? `(${v.sku})` : ''} — {money(v.price, 'USD')}
                        </strong>
                        <small>
                          {v.availableForSale ? 'Available' : 'Unavailable'} ·{' '}
                          {v.inventoryLevels.map((l) => `${l.location.name}: ${l.available ?? '—'}`).join(', ') || 'No inventory data'}
                        </small>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'orders' && (
          <div className={styles.panel}>
            <div className={styles.panelHead}>
              <h2>Orders</h2>
              <p className={styles.muted}>Read-only list from Shopify. Search by name, email, or status.</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadOrders();
                }}
                style={{ display: 'flex', gap: 8, marginTop: 10 }}
              >
                <input
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  placeholder="e.g. financial_status:paid"
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid #d9dee7' }}
                />
                <button type="submit" disabled={ordersLoading}>Search</button>
              </form>
            </div>
            {ordersError && <p className={styles.error}>{ordersError}</p>}
            <div className={styles.results}>
              <ul>
                {orders.map((o) => (
                  <li key={o.id}>
                    <strong>
                      <button
                        type="button"
                        onClick={() => void openOrder(o.id)}
                        style={{ background: 'none', border: 'none', padding: 0, color: '#1a56db', cursor: 'pointer', font: 'inherit' }}
                      >
                        {o.name}
                      </button>
                    </strong>
                    <small>
                      {o.customer?.displayName ?? o.email ?? 'Guest'} · {o.displayFinancialStatus ?? '—'} ·{' '}
                      {o.displayFulfillmentStatus ?? '—'} ·{' '}
                      {money(o.totalPriceSet.shopMoney.amount, o.totalPriceSet.shopMoney.currencyCode)}
                    </small>
                  </li>
                ))}
              </ul>
              {!ordersLoading && orders.length === 0 && !ordersError && (
                <p className={styles.muted}>No orders found.</p>
              )}
            </div>
            {orderPageInfo?.hasNextPage && (
              <button type="button" disabled={ordersLoading} onClick={() => void loadOrders(orderPageInfo.endCursor)}>
                {ordersLoading ? 'Loading…' : 'Load more'}
              </button>
            )}

            {orderDetailError && <p className={styles.error}>{orderDetailError}</p>}
            {selectedOrder && (
              <div className={styles.panel} style={{ marginTop: 16 }}>
                <div className={styles.panelHead}>
                  <h2>{selectedOrder.name}</h2>
                  <p className={styles.muted}>
                    {selectedOrder.customer?.displayName ?? selectedOrder.email ?? 'Guest'} ·{' '}
                    {new Date(selectedOrder.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className={styles.results}>
                  <ul>
                    {selectedOrder.lineItems.map((li, idx) => (
                      <li key={idx}>
                        <strong>
                          {li.title} × {li.quantity}
                        </strong>
                        <small>
                          {li.sku ?? '—'} ·{' '}
                          {money(li.originalUnitPriceSet.shopMoney.amount, li.originalUnitPriceSet.shopMoney.currencyCode)}
                        </small>
                      </li>
                    ))}
                  </ul>
                </div>
                <p className={styles.muted} style={{ marginTop: 12 }}>
                  Subtotal {selectedOrder.subtotalPriceSet ? money(selectedOrder.subtotalPriceSet.shopMoney.amount, selectedOrder.subtotalPriceSet.shopMoney.currencyCode) : '—'}
                  {' · '}Shipping {selectedOrder.totalShippingPriceSet ? money(selectedOrder.totalShippingPriceSet.shopMoney.amount, selectedOrder.totalShippingPriceSet.shopMoney.currencyCode) : '—'}
                  {' · '}Tax {selectedOrder.totalTaxSet ? money(selectedOrder.totalTaxSet.shopMoney.amount, selectedOrder.totalTaxSet.shopMoney.currencyCode) : '—'}
                  {' · '}Total {money(selectedOrder.totalPriceSet.shopMoney.amount, selectedOrder.totalPriceSet.shopMoney.currencyCode)}
                </p>
              </div>
            )}
          </div>
        )}

        <p className={styles.muted} style={{ marginTop: 24 }}>
          <a className={styles.brand} href="#">Back to chat</a>
        </p>
      </div>
    </main>
  );
}
