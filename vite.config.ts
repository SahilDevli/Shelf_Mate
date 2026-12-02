import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { eveVite } from "eve/vite";

export default defineConfig({
  server: {
    allowedHosts: ['.ngrok.app', '.ngrok-free.app', '.trycloudflare.com', 'outclass-bounding-maximize.ngrok-free.dev'],
    // Eve writes generated dev hosts, compiled agents, and runtime snapshots
    // inside .eve. Those files are not application source and OneDrive may lock
    // them while Vite's root watcher scans the project.
    watch: { ignored: ['**/.eve/**'] },
  },
  plugins: [
    react(),
    eveVite()
  ],
});
