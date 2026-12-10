import { defineConfig } from 'vite';
import solidPlugin from '@solidjs/vite-plugin';

// DEV ONLY: prints the map engine stats sent by the browser into this terminal
function engineStatsToTerminal() {
  return {
    name: 'engine-stats-to-terminal',
    configureServer(server) {
      server.middlewares.use('/__engine-stats', (req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const time = new Date().toLocaleTimeString();
          console.log(`\x1b[36m[map stats ${time}]\x1b[0m ${body}`);
          res.statusCode = 204;
          res.end();
        });
      });
      // other dev lines: [jxl stats], [post stats]
      server.middlewares.use('/__dev-log', (req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const tag = new URL(req.url, 'http://x').searchParams.get('tag') || 'dev';
          const time = new Date().toLocaleTimeString();
          console.log(`\x1b[35m[${tag} ${time}]\x1b[0m ${body}`);
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [solidPlugin(), engineStatsToTerminal()],
  server: {
    port: 3000,
    // allow opening the dev server through a Cloudflare tunnel (https link for your phone)
    allowedHosts: ['.trycloudflare.com'],
    // the C server (npm run dev starts it): live sync on /ws, like Caddy does in production
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:8787', ws: true },
      // the local Nostr relay for P2P (scripts/dev-relay.mjs)
      '/nostr': { target: 'ws://127.0.0.1:7447', ws: true },
    },
  },
  build: {
    target: 'esnext',
  },
  // the JPEG XL codec loads its own .wasm files; don't let Vite pre-bundle it
  optimizeDeps: {
    exclude: ['@jsquash/jxl'],
  },
  worker: {
    format: 'es',
  },
});
