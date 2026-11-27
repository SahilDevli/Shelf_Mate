// Verifies TOKENLESS Storefront API cart access for both stores.
// Usage: node scripts/testStorefrontCart.mjs [apiVersion]
// Sends NO credentials. Creates real (empty-checkout) carts, then removes the lines.

const VERSION = process.argv[2] ?? process.env.VITE_SHOPIFY_STOREFRONT_API_VERSION ?? "2026-07";
const ORIGIN = process.env.TEST_ORIGIN ?? "http://localhost:5173";

const STORES = {
  UrbanThread: "urbanthreads-9991.myshopify.com",
  GlowLab: "shelf-mate.myshopify.com",
};

const FIELDS = `fragment F on Cart { id totalQuantity checkoutUrl
  cost { subtotalAmount { amount currencyCode } }
  lines(first: 100) { nodes { id quantity merchandise { ... on ProductVariant { id title } } } } }`;
const UE = "userErrors { field message code }";

const results = [];
const record = (store, step, ok, detail = "") => {
  results.push({ store, step, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${store.padEnd(12)} ${step}${detail ? `  - ${detail}` : ""}`);
};

async function gql(domain, query, variables) {
  const res = await fetch(`https://${domain}/api/${VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} non-JSON: ${text.slice(0, 200)}`);
  }
  if (!res.ok || json.errors) {
    throw new Error(`HTTP ${res.status}: ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
  }
  return json.data;
}

async function testStore(name, domain) {
  // 0. CORS preflight, as a browser would send it (no token header).
  try {
    const pre = await fetch(`https://${domain}/api/${VERSION}/graphql.json`, {
      method: "OPTIONS",
      headers: {
        Origin: ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    const allow = pre.headers.get("access-control-allow-origin");
    record(name, "CORS preflight", pre.status < 400 && !!allow, `status ${pre.status}, allow-origin ${allow}`);
  } catch (e) {
    record(name, "CORS preflight", false, e.message);
  }

  // 1. A real in-stock variant GID (tokenless product read).
  let variants = [];
  try {
    const d = await gql(
      domain,
      `{ products(first: 5) { nodes { title variants(first: 3) { nodes { id title availableForSale } } } } }`,
    );
    variants = d.products.nodes
      .flatMap((p) => p.variants.nodes.map((v) => ({ ...v, product: p.title })))
      .filter((v) => v.availableForSale);
    record(name, "read variants", variants.length > 0, variants[0] ? `${variants[0].product} ${variants[0].id}` : "none available");
  } catch (e) {
    record(name, "read variants", false, e.message);
    return;
  }
  if (variants.length === 0) return;
  const [a, b] = [variants[0], variants[1] ?? variants[0]];

  try {
    // 2. cartCreate
    const c = (await gql(domain, `mutation($l:[CartLineInput!]){cartCreate(input:{lines:$l}){cart{...F} ${UE}}} ${FIELDS}`, { l: [{ merchandiseId: a.id, quantity: 1 }] })).cartCreate;
    if (c.userErrors.length || !c.cart) throw new Error(JSON.stringify(c.userErrors));
    record(name, "cartCreate", c.cart.totalQuantity === 1, c.cart.id.split("?")[0]);
    const id = c.cart.id;

    // 3. cart (read)
    const r = (await gql(domain, `query($id:ID!){cart(id:$id){...F}} ${FIELDS}`, { id })).cart;
    record(name, "cart (read)", r?.id === id && r.lines.nodes.length === 1);

    // 4. cartLinesAdd
    const add = (await gql(domain, `mutation($id:ID!,$l:[CartLineInput!]!){cartLinesAdd(cartId:$id,lines:$l){cart{...F} ${UE}}} ${FIELDS}`, { id, l: [{ merchandiseId: b.id, quantity: 1 }] })).cartLinesAdd;
    if (add.userErrors.length) throw new Error(JSON.stringify(add.userErrors));
    record(name, "cartLinesAdd", add.cart.totalQuantity === 2, `qty ${add.cart.totalQuantity}`);

    // 5. cartLinesUpdate
    const line = add.cart.lines.nodes[0];
    const up = (await gql(domain, `mutation($id:ID!,$l:[CartLineUpdateInput!]!){cartLinesUpdate(cartId:$id,lines:$l){cart{...F} ${UE}}} ${FIELDS}`, { id, l: [{ id: line.id, quantity: 3 }] })).cartLinesUpdate;
    if (up.userErrors.length) throw new Error(JSON.stringify(up.userErrors));
    record(name, "cartLinesUpdate", up.cart.lines.nodes.find((n) => n.id === line.id)?.quantity === 3);

    // 6. cartLinesRemove (all lines)
    const rm = (await gql(domain, `mutation($id:ID!,$ids:[ID!]!){cartLinesRemove(cartId:$id,lineIds:$ids){cart{...F} ${UE}}} ${FIELDS}`, { id, ids: up.cart.lines.nodes.map((n) => n.id) })).cartLinesRemove;
    if (rm.userErrors.length) throw new Error(JSON.stringify(rm.userErrors));
    record(name, "cartLinesRemove", rm.cart.totalQuantity === 0);

    // 7. Unknown cart behaves as "expired" (null), not an error.
    const gone = (await gql(domain, `query($id:ID!){cart(id:$id){id}}`, { id: "gid://shopify/Cart/doesnotexist123" })).cart;
    record(name, "unknown cart -> null", gone === null);
  } catch (e) {
    record(name, "cart operations", false, e.message);
  }
}

console.log(`Tokenless Storefront API test, version ${VERSION}, origin ${ORIGIN}\n`);
for (const [name, domain] of Object.entries(STORES)) await testStore(name, domain);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exitCode = failed.length ? 1 : 0;
