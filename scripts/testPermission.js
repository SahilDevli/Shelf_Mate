import "dotenv/config";

const stores = [
  {
    name: "UrbanThread",
    shop: process.env.SHOPIFY_URBANTHREAD_SHOP,
    token: process.env.SHOPIFY_URBANTHREAD_TOKEN,
    
  },
  {
    name: "GlowLab",
    shop: process.env.SHOPIFY_GLOWLAB_SHOP,
    token: process.env.SHOPIFY_GLOWLAB_TOKEN,
  },
];

const query = `
  query {
    currentAppInstallation {
      accessScopes {
        handle
      }
    }
  }
`;

async function checkScopes(store) {
  console.log(`\nChecking ${store.name}...`);

  if (!store.shop || !store.token) {
    console.log("Missing shop domain or Admin API token.");
    return;
  }

  const shop = store.shop
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");

  const response = await fetch(
    `https://${shop}/admin/api/2026-10/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": store.token,
      },
      body: JSON.stringify({ query }),
    }
  );

  const result = await response.json();

  if (!response.ok || result.errors) {
    console.log("Shopify API error:", JSON.stringify(result, null, 2));
    return;
  }

  const scopes =
    result.data.currentAppInstallation.accessScopes.map(
      (scope) => scope.handle
    );

  console.log("Granted scopes:", scopes);

  console.log(
    "read_orders:",
    scopes.includes("read_orders") ? "YES" : "NO"
  );

  console.log(
    "read_all_orders:",
    scopes.includes("read_all_orders") ? "YES" : "NO"
  );

  console.log(
    "read_customers:",
    scopes.includes("read_customers") ? "YES" : "NO"
  );
}

for (const store of stores) {
  try {
    await checkScopes(store);
  } catch (error) {
    console.error(`${store.name} failed:`, error.message);
  }
}