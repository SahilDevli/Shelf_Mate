import { useEffect, useRef } from 'react';
import type { EveMessage } from 'eve/react';
import {
  loadProcessedShopperCalls,
  saveProcessedShopperCalls,
  setShopper,
} from './shopperStore';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Stores the token from a successful rememberMe call, and clears it after a
 * full forgetMe. Each tool call is handled once, even after a reload.
 */
export function useShopperSync(messages: readonly EveMessage[]) {
  const processed = useRef<Set<string> | null>(null);

  useEffect(() => {
    processed.current ??= loadProcessedShopperCalls();
    const seen = processed.current;
    let changed = false;
    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      for (const part of m.parts) {
        if (part.type !== 'tool' || part.state !== 'completed' || seen.has(part.callId)) continue;
        if (part.name !== 'rememberMe' && part.name !== 'forgetMe') continue;
        seen.add(part.callId);
        changed = true;
        const out = isRecord(part.output) ? part.output : null;
        if (!out || out.ok !== true) continue;
        if (part.name === 'rememberMe' && typeof out.email === 'string' && typeof out.token === 'string') {
          setShopper({ email: out.email, token: out.token });
        } else if (part.name === 'forgetMe' && out.signedOut === true) {
          setShopper(null);
        }
      }
    }
    if (changed) saveProcessedShopperCalls(seen);
  }, [messages]);
}
