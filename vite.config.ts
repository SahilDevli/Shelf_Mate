import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { eveVite } from "eve/vite";

export default defineConfig({
  server: { allowedHosts: ['.ngrok.app', '.ngrok-free.app', '.trycloudflare.com', 'outclass-bounding-maximize.ngrok-free.dev'] },
  plugins: [
    react(),
    eveVite()
  ],
});