import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEveAgent, type EveMessage } from 'eve/react';
import './App.css';
import ChatBot, {
  type ChatMessage,
  type ChatStatus,
} from './components/Chatbot/Chatbot';
import MessageContent, { type AddToCart } from './components/Chatbot/MessageContent';
import AuthBar from './components/Auth/AuthBar';
import ShopperBadge from './components/Auth/ShopperBadge';
import CartButton from './components/Cart/CartButton';
import AdminDashboard from './components/Admin/AdminDashboard';
import { applyAgentCartChange, STORE_KEYS, useAgentCartSync, type StoreKey } from './services/cart';
import { agentHeaders, cartAddHeader } from './services/memory/agentHeaders';
import { useShopperSync } from './services/memory/useShopperSync';
import {
  AdminSessionProvider,
  useAdminSession,
} from './context/AdminSessionContext';

const textOf = (m: EveMessage) =>
  m.parts
    .flatMap((p) => (p.type === 'text' ? [p.text] : []))
    .join('\n\n')
    .trim();

/** Minimal hash-based toggle: '#admin' shows the admin dashboard, anything else shows chat. */
function useIsAdminRoute() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return hash === '#admin';
}

function AppContent() {
  const { isAdmin } = useAdminSession();
  const showDashboard = useIsAdminRoute() && isAdmin;

  const agent = useEveAgent({ headers: agentHeaders });
  const resuming = agent.status === 'resuming';
  useAgentCartSync(agent.messages);
  useShopperSync(agent.messages);
  const busy = agent.status === 'busy' || resuming;

  /**
   * Card "Add to cart": adds to the storefront cart right away (the click is the
   * shopper's approval), then tells the assistant. The header lets the server
   * save the add to the shopper's profile and suggest a next product.
   */
  const { send } = agent;
  const addToCart = useCallback<AddToCart>(
    async ({ store, product, variant }) => {
      if (!STORE_KEYS.includes(store as StoreKey)) return false;
      const ok = await applyAgentCartChange({
        store: store as StoreKey,
        mode: 'add',
        items: [{ variantId: variant.id, quantity: 1 }],
        removeVariantIds: [],
      });
      if (!ok) return false;
      const option =
        variant.title && variant.title !== 'Default Title' ? ` (${variant.title})` : '';
      void send(`Added to cart: ${product.title}${option}`, {
        headers: cartAddHeader({
          id: crypto.randomUUID(),
          store,
          variantId: variant.id,
          quantity: 1,
        }),
      });
      return true;
    },
    [send],
  );

  const messages = useMemo<ChatMessage[]>(
    () =>
      agent.messages.flatMap((m): ChatMessage[] => {
        const text = textOf(m);
        if (m.role === 'user') {
          return text ? [{ id: m.id, role: 'user', content: text }] : [];
        }
        if (m.parts.length === 0) return [];
        return [
          {
            id: m.id,
            role: 'assistant',
            copyText: text || undefined,
            content: (
              <MessageContent
                message={m}
                respond={agent.respond}
                disabled={resuming}
                onAddToCart={isAdmin ? undefined : addToCart}
                addDisabled={busy}
              />
            ),
          },
        ];
      }),
    [agent.messages, agent.respond, resuming, isAdmin, addToCart, busy],
  );

  const status: ChatStatus = agent.error
    ? 'error'
    : agent.status === 'busy'
      ? agent.messages.at(-1)?.role === 'assistant' &&
        agent.messages.at(-1)?.parts.length
        ? 'streaming'
        : 'submitted'
      : 'ready';

  const retry = () => {
    const lastUser = agent.messages.findLast((m) => m.role === 'user');
    const text = lastUser && textOf(lastUser);
    if (text) void agent.send(text);
  };

  if (showDashboard) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <AuthBar />
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <AdminDashboard />
        </div>
      </div>
    );
  }

  const shopperSlot = (
    <ShopperBadge
      disabled={busy}
      onSubmitEmail={(email) =>
        void send(`Please remember me. My registered email is ${email}`)
      }
    />
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <AuthBar shopperSlot={shopperSlot} />
      {!isAdmin && <CartButton />}
      <div style={{ flex: 1, minHeight: 0 }}>
    <ChatBot
      title="ShelfMate"
      subtitle="UrbanThread · GlowLab"
      greeting="Hi, I'm ShelfMate. What are you shopping for today?"
      suggestions={[
        // 'I want a formal shirt for office',
        // 'Which sunscreen is good for dry skin?',
        // 'Show me my cart',
      ]}
      messages={messages}
      status={status}
      error={agent.error ? 'Something went wrong. Please try again.' : null}
      onSend={(text) => void agent.send(text)}
      onStop={() => void agent.cancel()}
      onRetry={retry}
    />
      </div>
    </div>
  );
}

function App() {
  return (
    <AdminSessionProvider>
      <AppContent />
    </AdminSessionProvider>
  );
}

export default App;
