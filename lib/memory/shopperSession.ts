import { defineState } from "eve/context";
import type { PendingNeeds, StoreKey } from "./types.ts";

export interface ShopperSessionState {
  /** Email accepted by rememberMe in this chat (the browser also gets a token for later chats). */
  email: string | null;
  /** Needs stated in this chat, not saved until a cart add from that store. */
  pending: Partial<Record<StoreKey, PendingNeeds>>;
}

export const shopperSession = defineState<ShopperSessionState>("shelfmate.shopper", () => ({
  email: null,
  pending: {},
}));

/** State is available in tools and hooks; elsewhere this returns null instead of throwing. */
export function readShopperSession(): ShopperSessionState | null {
  try {
    return shopperSession.get();
  } catch {
    return null;
  }
}

export function updateShopperSession(fn: (s: ShopperSessionState) => ShopperSessionState): boolean {
  try {
    shopperSession.update(fn);
    return true;
  } catch {
    return false;
  }
}
