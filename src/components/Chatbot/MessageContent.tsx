import { useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { EveMessage, EveToolPart } from "eve/react";
import type {
  CartSummary,
  Money,
  ProductSummary,
} from "../../../lib/shopify/types";
import styles from "./MessageContent.module.scss";

type Respond = (
  answers: { interactionId: string; optionId?: string; text?: string }[],
) => unknown;

interface Props {
  message: EveMessage;
  respond: Respond;
  /** Disable approval buttons (e.g. while resuming) */
  disabled?: boolean;
  /** Product cards show an Add to cart button when set */
  onAddToCart?: AddToCart;
  /** Disable Add to cart buttons (e.g. while the assistant is replying) */
  addDisabled?: boolean;
}

const STORE_NAMES: Record<string, string> = {
  urbanthread: "UrbanThread",
  glowlab: "GlowLab",
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/* ---------------------------------- text ---------------------------------- */

function Text({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}

/* -------------------------------- products -------------------------------- */

function priceLabel(p: ProductSummary): string | undefined {
  if (!p.priceRange) return undefined;
  const { min, max } = p.priceRange;
  return min.amount === max.amount
    ? min.formatted
    : `${min.formatted} – ${max.formatted}`;
}

type Variant = ProductSummary["variants"][number];
type CardProduct = ProductSummary & { matchReasons?: string[]; alreadyAdded?: boolean };

export interface AddToCartRequest {
  store: string;
  product: ProductSummary;
  variant: Variant;
}
export type AddToCart = (req: AddToCartRequest) => Promise<boolean>;

/** Option names that have more than one value (single-value options need no picker). */
function optionChoices(variants: Variant[]) {
  const map = new Map<string, string[]>();
  for (const v of variants)
    for (const o of v.options) {
      const list = map.get(o.name) ?? [];
      if (!list.includes(o.label)) list.push(o.label);
      map.set(o.name, list);
    }
  return [...map].filter(([, labels]) => labels.length > 1);
}

const optionOf = (v: Variant, name: string) => v.options.find((o) => o.name === name)?.label;

function ProductCard({
  product,
  store,
  onAddToCart,
  disabled,
}: {
  product: CardProduct;
  store?: string;
  onAddToCart?: AddToCart;
  disabled?: boolean;
}) {
  const firstAvailable = product.variants.find((v) => v.available !== false) ?? product.variants[0];
  const [variantId, setVariantId] = useState(firstAvailable?.id);
  const [state, setState] = useState<"idle" | "adding" | "added" | "failed">("idle");
  const variant = product.variants.find((v) => v.id === variantId) ?? firstAvailable;
  const choices = optionChoices(product.variants);

  /** Picks the best variant with this option value, keeping the other selections when possible. */
  const choose = (name: string, label: string) => {
    const candidates = product.variants.filter((v) => optionOf(v, name) === label);
    const score = (v: Variant) =>
      (v.available !== false ? 100 : 0) +
      (variant ? v.options.filter((o) => o.name !== name && optionOf(variant, o.name) === o.label).length : 0);
    const best = [...candidates].sort((a, b) => score(b) - score(a))[0];
    if (best) {
      setVariantId(best.id);
      setState("idle");
    }
  };

  const price = variant?.price?.formatted ?? priceLabel(product);
  const listPrice = variant?.listPrice;
  const discount =
    listPrice && variant?.price
      ? Math.round((1 - variant.price.amount / listPrice.amount) * 100)
      : 0;
  const soldOut = variant?.available === false;
  const image = variant?.image ?? product.image;
  const reasons = product.matchReasons ?? [];

  const add = async () => {
    if (!onAddToCart || !variant || !store || soldOut) return;
    setState("adding");
    const ok = await onAddToCart({ store, product, variant }).catch(() => false);
    setState(ok ? "added" : "failed");
  };

  return (
    <li className={styles.product}>
      <div className={styles.media}>
        {image ? (
          <img src={image} alt={product.title} loading="lazy" decoding="async" />
        ) : (
          <span className={styles.mediaFallback} aria-hidden="true">
            {product.title.slice(0, 1)}
          </span>
        )}
        <div className={styles.badges}>
          {discount >= 5 && <span className={styles.badgeSale}>-{discount}%</span>}
          {reasons.length > 0 && <span className={styles.badgeFit}>For you</span>}
          {product.alreadyAdded && <span className={styles.badgeMuted}>In your cart</span>}
        </div>
      </div>

      <div className={styles.productBody}>
        <h4 className={styles.productTitle}>{product.title}</h4>

        <div className={styles.priceRow}>
          {price && <span className={styles.price}>{price}</span>}
          {listPrice && <s className={styles.listPrice}>{listPrice.formatted}</s>}
        </div>

        {reasons.length > 0 && (
          <ul className={styles.reasons}>
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}

        {choices.slice(0, 2).map(([name, labels]) => (
          <div key={name} className={styles.optionRow} role="group" aria-label={name}>
            <span className={styles.optionName}>{name}</span>
            <div className={styles.optionChips}>
              {labels.slice(0, 8).map((label) => {
                const selected = variant ? optionOf(variant, name) === label : false;
                const available = product.variants.some(
                  (v) => optionOf(v, name) === label && v.available !== false,
                );
                return (
                  <button
                    key={label}
                    type="button"
                    className={styles.optionChip}
                    aria-pressed={selected}
                    data-unavailable={!available || undefined}
                    onClick={() => choose(name, label)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        <div className={styles.productActions}>
          {onAddToCart && store && (
            <button
              type="button"
              className={styles.addBtn}
              data-state={state}
              disabled={disabled || soldOut || state === "adding"}
              onClick={() => void add()}
            >
              {soldOut
                ? "Sold out"
                : state === "adding"
                  ? "Adding…"
                  : state === "added"
                    ? "✓ Added"
                    : state === "failed"
                      ? "Try again"
                      : "Add to cart"}
            </button>
          )}
          {product.url && (
            <a
              className={styles.viewLink}
              href={product.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View ${product.title} in the store`}
            >
              View
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

function ProductList({
  store,
  products,
  onAddToCart,
  disabled,
}: {
  store?: string;
  products: CardProduct[];
  onAddToCart?: AddToCart;
  disabled?: boolean;
}) {
  if (products.length === 0) return null;
  return (
    <section className={styles.panel} aria-label="Products">
      {store && (
        <header className={styles.panelHead}>
          <span className={styles.storeTag}>{STORE_NAMES[store] ?? store}</span>
          <span className={styles.muted}>
            {products.length} {products.length === 1 ? "product" : "products"}
          </span>
        </header>
      )}
      <ul className={styles.productGrid} data-single={products.length === 1 || undefined}>
        {products.map((p) => (
          <ProductCard
            key={p.id}
            product={p}
            store={store}
            onAddToCart={onAddToCart}
            disabled={disabled}
          />
        ))}
      </ul>
    </section>
  );
}

/* ---------------------------------- carts --------------------------------- */

const TOTAL_LABELS: Record<string, string> = {
  subtotal: "Subtotal",
  items_discount: "Discount",
  discount: "Discount",
  fulfillment: "Shipping",
  shipping: "Shipping",
  tax: "Tax",
  total: "Total",
};

function CartCard({
  store,
  cart,
  heading,
  previous,
}: {
  store?: string;
  cart: CartSummary;
  heading: string;
  previous?: CartSummary["lineItems"];
}) {
  const count = cart.lineItems.reduce((n, l) => n + l.quantity, 0);
  const total =
    cart.totals.find((t) => t.type === "total") ??
    cart.totals[cart.totals.length - 1];
  const rows = cart.totals.filter((t) => t.type !== "total");
  const warnings = cart.messages.filter((m) => m.text);
  const prevQty = new Map(previous?.map((l) => [l.variantId, l.quantity]));

  return (
    <section className={styles.panel} aria-label={heading}>
      <header className={styles.panelHead}>
        <span className={styles.storeTag}>
          {store ? (STORE_NAMES[store] ?? store) : "Cart"}
        </span>
        <span className={styles.muted}>
          {heading} · {count} {count === 1 ? "item" : "items"}
        </span>
      </header>

      <ul className={styles.lines}>
        {cart.lineItems.map((l) => {
          const was = prevQty.get(l.variantId);
          const lineTotal = l.totals.find((t) => t.type === "subtotal") ?? l.totals[0];
          return (
            <li key={l.lineId ?? l.variantId}>
              <span className={styles.lineTitle}>
                {l.title ?? "Item"}
                {was !== undefined && was !== l.quantity && (
                  <em className={styles.changed}>
                    {" "}
                    (was {was})
                  </em>
                )}
                {was === undefined && previous && (
                  <em className={styles.changed}> (new)</em>
                )}
              </span>
              <span className={styles.qty}>× {l.quantity}</span>
              <span className={styles.lineTotal}>{lineTotal?.formatted ?? ""}</span>
            </li>
          );
        })}
      </ul>

      {(rows.length > 0 || total) && (
        <dl className={styles.totals}>
          {rows.map((t) => (
            <div key={t.type}>
              <dt>{TOTAL_LABELS[t.type] ?? t.type}</dt>
              <dd>{t.formatted}</dd>
            </div>
          ))}
          {total && (
            <div className={styles.grand}>
              <dt>{TOTAL_LABELS[total.type] ?? "Total"}</dt>
              <dd>{total.formatted}</dd>
            </div>
          )}
        </dl>
      )}

      {warnings.map((m, i) => (
        <p key={i} className={styles.notice}>
          {m.text}
        </p>
      ))}
    </section>
  );
}

/* -------------------------------- approvals ------------------------------- */

function Approval({
  part,
  respond,
  disabled,
}: {
  part: EveToolPart;
  respond: Respond;
  disabled?: boolean;
}) {
  const [sent, setSent] = useState(false);
  const ix = part.interaction;
  if (!ix) return null;

  if (ix.status === "settled") {
    if (ix.outcome === "accepted") return <p className={styles.decision}>✓ Approved</p>;
    if (ix.outcome === "declined") return <p className={styles.decision}>✕ Declined</p>;
    return null;
  }

  const options = ix.request.options ?? [];
  return (
    <section className={styles.approval} role="group" aria-label="Approval required">
      <p className={styles.approvalLabel}>Needs your approval</p>
      <p className={styles.approvalPrompt}>{ix.request.prompt}</p>
      <div className={styles.approvalActions}>
        {options.map((o, i) => (
          <button
            key={o.id}
            type="button"
            className={i === 0 ? styles.approve : styles.decline}
            disabled={disabled || sent}
            onClick={() => {
              setSent(true);
              void Promise.resolve(
                respond([{ interactionId: ix.interactionId, optionId: o.id }]),
              ).catch(() => setSent(false));
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------------------------------- tools --------------------------------- */

const ACTIVITY: Record<string, string> = {
  searchProducts: "Searching the catalog",
  lookupProducts: "Looking up products",
  getProductDetails: "Getting product details",
  createCart: "Creating your cart",
  getCart: "Checking your cart",
  updateCart: "Updating your cart",
  cancelCart: "Cancelling your cart",
  placeOrder: "Opening your cart for checkout",
  rememberMe: "Checking your email",
  noteShopperNeeds: "Noting your preferences",
  updateShopperProfile: "Updating your profile",
  forgetMe: "Forgetting your saved data",
  checkPreferredSize: "Checking your size",
};

function ToolResult({
  part,
  respond,
  disabled,
  onAddToCart,
  addDisabled,
}: {
  part: EveToolPart;
  respond: Respond;
  disabled?: boolean;
  onAddToCart?: AddToCart;
  addDisabled?: boolean;
}) {
  if (part.kind === "control") return null;

  const approval = <Approval part={part} respond={respond} disabled={disabled} />;

  if (part.state === "failed") {
    return (
      <>
        {approval}
        <p className={styles.notice}>
          Couldn’t complete “{part.label}”. You can ask me to try again.
        </p>
      </>
    );
  }
  if (part.state === "rejected" || part.state === "cancelled") return approval;

  if (part.state !== "completed") {
    // streaming | requested | approval | running | blocked
    if (part.state === "approval" || part.interaction?.status === "open") {
      return approval;
    }
    return (
      <p className={styles.activity} role="status">
        <span className={styles.spinner} aria-hidden="true" />
        {ACTIVITY[part.name] ?? part.label}…
      </p>
    );
  }

  const out = isRecord(part.output) ? part.output : undefined;
  if (!out) return approval;
  const store = typeof out.store === "string" ? out.store : undefined;

  switch (part.name) {
    case "searchProducts":
    case "lookupProducts":
      return (
        <ProductList
          store={store}
          products={Array.isArray(out.products) ? (out.products as CardProduct[]) : []}
          onAddToCart={onAddToCart}
          disabled={addDisabled}
        />
      );
    case "getProductDetails":
      return isRecord(out.product) ? (
        <ProductList
          store={store}
          products={[out.product as unknown as CardProduct]}
          onAddToCart={onAddToCart}
          disabled={addDisabled}
        />
      ) : null;
    case "createCart":
    case "getCart":
    case "updateCart":
      return isRecord(out.cart) ? (
        <>
          {approval}
          <CartCard
            store={store}
            cart={out.cart as unknown as CartSummary}
            heading={
              part.name === "createCart"
                ? "Cart created"
                : part.name === "updateCart"
                  ? "Cart updated"
                  : "Your cart"
            }
            previous={
              part.name === "updateCart" && Array.isArray(out.previous)
                ? (out.previous as CartSummary["lineItems"])
                : undefined
            }
          />
        </>
      ) : null;
    case "cancelCart":
      return (
        <>
          {approval}
          <p className={styles.decision}>Cart cancelled.</p>
        </>
      );
    case "rememberMe":
      return out.ok === true ? (
        <p className={styles.memoryNote}>✓ I'll remember your preferences for next time.</p>
      ) : null;
    case "forgetMe":
      return out.ok === true ? (
        <p className={styles.memoryNote}>Your saved data has been deleted.</p>
      ) : null;
    case "placeOrder":
      return (
        <>
          {approval}
          <p className={styles.decision}>
            Your cart is open. Review your items, then use the Shopify checkout button to place your order.
          </p>
        </>
      );
    default:
      return approval;
  }
}

/* --------------------------------- message -------------------------------- */

export default function MessageContent({
  message,
  respond,
  disabled,
  onAddToCart,
  addDisabled,
}: Props): ReactNode {
  const blocks: ReactNode[] = [];
  message.parts.forEach((part, i) => {
    if (part.type === "text") {
      if (part.text.trim()) blocks.push(<Text key={part.id ?? `t${i}`} text={part.text} />);
    } else if (part.type === "tool") {
      if (part.hidden) return;
      blocks.push(
        <ToolResult
          key={part.callId}
          part={part}
          respond={respond}
          disabled={disabled}
          onAddToCart={onAddToCart}
          addDisabled={addDisabled}
        />,
      );
    }
  });
  return <div className={styles.stack}>{blocks}</div>;
}

export type { Money };
