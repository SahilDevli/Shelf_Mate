# ShelfMate-Bot — Project Flow

ShelfMate is a shopping assistant for two Shopify stores (**UrbanThread** for apparel and **GlowLab** for skincare). A shopper chats (or speaks) in the browser, an LLM decides which tool to call, tools fetch live data from Shopify or the shopper database, and the model turns that data into a reply.

---

## 1. High-level architecture

| Layer | What it does | Where it lives |
| --- | --- | --- |
| Chat UI | Text input, voice input, product cards, cart drawer | `src/components/Chatbot/`, `src/App.tsx` |
| Agent runtime | Connects UI ↔ LLM, runs tools, streams responses | `eve` (`agent/agent.ts`, `agent/channels/eve.ts`) |
| LLM routing | Sends the prompt to the model through **Vercel AI Gateway** | `AI_GATEWAY_API_KEY`, model ID in `agent/agent.ts` |
| Tools | Callable functions the LLM can invoke (cart, search, memory, admin) | `agent/tools/*.ts` |
| Shopify layer | Talks to Shopify UCP (MCP) for carts, catalog, checkout | `lib/shopify/` |
| Shopper memory | Stores/recalls profiles in **Neon Postgres** | `lib/memory/`, `agent/memory/shopper.ts` |
| Admin API | Server-side Shopify Admin routes for the `/admin` page | `api/admin/`, `lib/admin/` |

```mermaid
flowchart LR
    U[User types / speaks] --> UI[ChatBot UI]
    UI --> A[Eve Agent]
    A --> G[Vercel AI Gateway]
    G --> M[LLM]
    M -->|tool call| T[Agent Tool]
    T --> S[Shopify UCP / MCP]
    T --> DB[(Neon Postgres)]
    S --> T
    DB --> T
    T --> M
    M --> A
    A --> UI
```

---

## 2. Step-by-step flow

### Step 1 — User enters text in the chat

The React app uses `useEveAgent` (in `src/App.tsx`) to hold the conversation. The `ChatBot` component collects the message from the textarea (or from the microphone via `useSpeechToText`) and calls `onSend(text)`, which calls `agent.send(text)`.

```tsx
// src/App.tsx (simplified)
const agent = useEveAgent({ headers: agentHeaders });

<ChatBot
  messages={messages}
  status={status}
  onSend={(text) => void agent.send(text)}
/>
```

### Step 2 — The text goes to the LLM via Vercel AI Gateway

The agent is defined in `agent/agent.ts`. The model string is a **Vercel AI Gateway model ID** (`provider/model`), and the gateway is authenticated with `AI_GATEWAY_API_KEY`:

```ts
// agent/agent.ts
import { defineAgent } from "eve";

export default defineAgent({
  model: "nvidia/nemotron-3.5-lightning-free",
  reasoning: "high",
});
```

Under the hood the request goes to Vercel AI Gateway, which routes it to the selected model. With the raw Vercel AI SDK the same step looks like this:

```ts
import { gateway } from "ai";

const model = gateway("nvidia/nemotron-3.5-lightning-free");
// The model receives the system instructions + chat history + the list of available tools
```

The system instructions in `agent/instructions.md` tell the model how to behave (pick the right store, always use tools for facts, ask for approval before cart changes, etc.).

### Step 3 — The model picks a tool based on the user's message

The Vercel AI SDK sends the user's text **together with every tool's name, description, and input schema** to the model. The model does not execute code itself — it only returns a structured *tool call* like `{ name: "getCart", arguments: { store: "urbanthread", cartId: "..." } }`. The agent runtime then runs the matching TypeScript `execute()` function.

Each tool is created with `defineTool` from `eve/tools`, e.g. `agent/tools/getCart.ts`:

```ts
export default defineTool({
  description: "Read a cart (Shopify get_cart) by its ID in the store it was created in...",
  inputSchema: getCartInput, // zod schema
  label: { start: ({ store }) => `Get ${store} cart` },
  async execute(input, ctx) {
    return getCart(getDefaultUcpClient(), input, ctx.abortSignal);
  },
});
```

---

## 3. Example: "Show me my cart"

1. **User types:** `Show me my cart`
2. **UI → Agent:** `agent.send("Show me my cart")`.
3. **Agent → Gateway → LLM:** the text, chat history, instructions, and tool definitions are sent to the model.
4. **Model decides:** this is a cart read, so it returns a tool call:
   ```json
   { "tool": "getCart", "input": { "store": "urbanthread", "cartId": "gid://shopify/Cart/..." } }
   ```
5. **Tool executes:** `agent/tools/getCart.ts` calls `getCart()` in `lib/shopify/operations.ts`, which sends a JSON-RPC `tools/call` request (`get_cart`) to that store's Shopify UCP/MCP endpoint through `lib/shopify/ucp-client.ts`.
6. **Shopify returns cart data:** line items, quantities, prices, totals, checkout URL — validated and summarized by `summarizeCart()`.
7. **Tool result → Model:** the tool's JSON result is appended to the conversation.
8. **Model responds:** it writes a natural reply in its own words, e.g. *"Your cart has 2 items: a **Blue Oxford Shirt (M)** at **₹1,499** and **Trousers (32)** at **₹1,299** — total **₹2,798**. Want me to open checkout?"* The UI streams this answer back to the shopper.

```mermaid
sequenceDiagram
    participant U as User
    participant UI as Chat UI
    participant A as Eve Agent
    participant L as LLM (via Vercel AI Gateway)
    participant T as getCart Tool
    participant S as Shopify (UCP/MCP)

    U->>UI: "Show me my cart"
    UI->>A: agent.send(text)
    A->>L: prompt + history + tool schemas
    L-->>A: tool call: getCart
    A->>T: execute(input)
    T->>S: JSON-RPC get_cart
    S-->>T: cart JSON (items, totals)
    T-->>A: summarized cart
    A->>L: tool result
    L-->>A: text answer
    A-->>UI: streamed response
    UI-->>U: "Your cart has ..."
```

> **Cart writes** (`createCart`, `updateCart`, `cancelCart`) follow the same loop, but the UI shows **approve / decline** buttons first (`useAgentCartSync.ts`). Only after the shopper approves does the app apply the change to the storefront cart.

---

## 4. Example: how the agent gets data from Neon (Postgres)

Neon is used as the shopper-memory database. The connection string is `DB_CONNECTION_STRING`; access goes through a pooled `pg` client in `lib/memory/db.ts`, and schema (`glowlab_shoppers`, `urbanthread_shoppers`, `shopper_cart_events`) is created automatically on first query.

There are two ways the agent reads Neon:

### A. Automatic recall at the start of every turn

`agent/memory/shopper.ts` registers a memory provider that runs on `turn.started`. Before the model answers, it looks up the identified shopper's email and loads their saved profiles:

```ts
// agent/memory/shopper.ts (simplified)
const provider = defineMemoryProvider({
  recall: {
    async "turn.started"(ctx) {
      const shopper = currentShopper(ctx.session.auth.current);
      if (!shopper) return { messages: [{ id: "shopper-profile", content: NOT_IDENTIFIED }] };
      const profiles = await getProfiles(shopper.email); // queries Neon
      return { messages: [{ id: "shopper-profile", content: formatRecall(shopper.email, profiles) }] };
    },
  },
});
```

`getProfiles()` calls `query()` in `lib/memory/db.ts`:

```ts
// lib/memory/profileStore.ts
export async function getProfile(store: StoreKey, email: string) {
  const rows = await query(
    `SELECT * FROM ${TABLE[store]} WHERE email = $1`, // table name is fixed, never user input
    [email],
  );
  return rows[0] ? toProfile(store, rows[0]) : null;
}
```

The result is injected as a hidden `shopper-profile` message so the model knows, for example: *"GlowLab: skin type dry, budget ₹500–₹1,500."* The model then personalizes its next answer (e.g. searches with skin-type keywords) **without asking the user again**.

### B. Tool calls that write/read memory

When the shopper gives their email, the model calls the `rememberMe` tool (`agent/tools/rememberMe.ts`):

1. Normalize email → verify it against Shopify customers → `registerShopper()` inserts/updates rows in Neon for both stores (`INSERT ... ON CONFLICT (email) DO UPDATE`).
2. `getProfiles()` reads the saved profiles back.
3. The tool returns a signed shopper token to the browser (the model never sees the token) and the browser stores it so the shopper is recognised on future visits.

Other memory tools:

| Tool | Effect on Neon |
| --- | --- |
| `noteShopperNeeds` | Stores pending needs in session state only — **not** in Neon yet |
| `updateShopperProfile` | Explicitly updates skin type / size / budget via `correctProfile()` |
| `forgetMe` | Deletes rows from shopper tables and `shopper_cart_events` |
| Cart add (approved) | `recordCartAdd()` logs an event in `shopper_cart_events` and promotes pending needs into the profile |

### Sequence: "Remember me, my email is … and I have dry skin"

```mermaid
sequenceDiagram
    participant U as User
    participant L as LLM
    participant T as rememberMe Tool
    participant P as profileStore.ts
    participant N as Neon Postgres

    U->>L: "Remember me — priya@example.com, I have dry skin"
    L->>T: rememberMe({ email })
    T->>P: registerShopper(email, ...)
    P->>N: INSERT INTO glowlab_shoppers ... ON CONFLICT UPDATE
    T->>P: getProfiles(email)
    P->>N: SELECT * FROM glowlab_shoppers WHERE email = $1
    N-->>P: profile rows
    P-->>T: ShopperProfile[]
    T-->>L: { ok: true, saved: [...] } (token hidden from model)
    L-->>U: "Got it — I'll remember your dry skin..."
```

On the next chat turn (or a later visit with the saved token), step **A** automatically loads that profile from Neon and prepends it to the conversation, so the model answers with the shopper's saved preferences in context.

---

## 5. Key files

| File | Purpose |
| --- | --- |
| `agent/agent.ts` | Agent definition and model ID (Vercel AI Gateway) |
| `agent/instructions.md` | System prompt / behaviour rules |
| `agent/channels/eve.ts` | Channel + shopper auth for the chat endpoint |
| `agent/tools/*.ts` | Tools exposed to the LLM (`getCart`, `searchProducts`, `rememberMe`, …) |
| `agent/memory/shopper.ts` | Recalls Neon shopper profile at `turn.started` |
| `lib/shopify/ucp-client.ts` | JSON-RPC client for Shopify UCP/MCP tools |
| `lib/shopify/operations.ts` | Catalog, cart and checkout helpers + input validation |
| `lib/memory/db.ts` | Neon connection pool, schema and transaction/lock helpers |
| `lib/memory/profileStore.ts` | Profile read/write/delete queries |
| `src/App.tsx` | Connects `useEveAgent` to `ChatBot` and cart sync |
| `src/services/cart/useAgentCartSync.ts` | Approve/decline cart changes in the storefront |
| `api/admin/*` | Server-side Shopify Admin API routes for the admin page |
