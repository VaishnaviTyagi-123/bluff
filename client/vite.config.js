import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the client talks to the Node server through this proxy,
// so you only open http://localhost:5180. Set VITE_SERVER_URL in production (Vercel).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    host: true, // also reachable from phones on the same Wi-Fi
    proxy: { '/socket.io': { target: 'http://localhost:4000', ws: true } },
  },
});
