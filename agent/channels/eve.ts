import { eveChannel } from "eve/channels/eve";
import { shelfmateAuth } from "../../lib/memory/channelAuth.ts";

export default eveChannel({
  // Verified Shopify id_token -> anonymous visitor UUID -> generic anonymous.
  auth: shelfmateAuth,
});
