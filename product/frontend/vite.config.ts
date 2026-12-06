import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Use the same proxy target for local development and preview checks.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxyTarget = env.VITE_PROXY_TARGET || 'http://localhost:8000';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      // One anchored regex per backend route, rather than bare prefixes.
      //
      // Three things this has to get right, each of which broke in turn:
      //   - A prefix key such as '/solve' also matches the client-side route
      //     '/solver', so a deep link to that page was proxied to the backend
      //     and came back as "Route not found". Hence the anchors.
      //   - Anchoring means every route must be listed: '^/benchmark$' alone
      //     misses '/benchmark-families'.
      //   - Vite matches against req.url, which includes the query string, so
      //     '^/benchmark$' alone also misses '/benchmark?dataset=...'. Hence
      //     the optional query group.
      // A route that fails to match here does not error: it falls through to
      // the SPA fallback and returns index.html with status 200, which the
      // client then fails to parse as JSON. Keep this list in step with
      // server.js.
      proxy: Object.fromEntries(
        ['/solve', '/benchmark', '/benchmark-families', '/health'].map(
          (route) => [
            `^${route}(\\?.*)?$`,
            { target: proxyTarget, changeOrigin: true },
          ],
        ),
      ),
    },
    preview: {
      port: 4173,
    },
  };
});
